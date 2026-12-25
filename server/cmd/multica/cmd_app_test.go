package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestCheckBlockedLarkSubcommand(t *testing.T) {
	t.Parallel()

	blocked := [][]string{
		{"config"},
		{"config", "set", "--app-id", "x"},
		{"CONFIG", "show"},
		{"auth"},
		{"auth", "login"},
		{"--as", "user", "auth", "login"},
		{"--profile=work", "config", "init"},
		{"-p", "work", "config"},
		{"--verbose", "auth"},
		{"--", "config"},
		{"event", "+subscribe"},
		{"--format", "json", "event", "+subscribe", "--type", "im"},
		{"event", "subscribe"},
	}
	for _, args := range blocked {
		if err := checkBlockedLarkSubcommand(args); err == nil {
			t.Errorf("checkBlockedLarkSubcommand(%v) = nil, want blocked error", args)
		}
	}

	allowed := [][]string{
		{"--help"},
		{"skills", "list"},
		{"skills", "read", "docs"},
		{"--as", "user", "docs", "+fetch", "--doc", "abc"},
		{"--profile", "auth", "docs", "+fetch"},
		{"-f", "json", "im", "+messages-list", "--chat-id", "oc_123"},
		{"event", "list"},
	}
	for _, args := range allowed {
		if err := checkBlockedLarkSubcommand(args); err != nil {
			t.Errorf("checkBlockedLarkSubcommand(%v) = %v, want nil", args, err)
		}
	}
}

func TestBuildManagedCLIAppChildEnvStripsAmbientLarkVars(t *testing.T) {
	t.Parallel()

	base := []string{
		"PATH=/usr/bin",
		"LARKSUITE_CLI_AUTH_PROXY=http://stale",
		"LARKSUITE_CLI_USER_ACCESS_TOKEN=old-token",
		"KEEP_ME=1",
	}
	env := buildManagedCLIAppChildEnv(base, map[string]string{
		"LARKSUITE_CLI_PROXY_ENABLE":      "1",
		"LARKSUITE_CLI_USER_ACCESS_TOKEN": "new-token",
	})
	joined := strings.Join(env, "\n")
	if strings.Contains(joined, "LARKSUITE_CLI_AUTH_PROXY") {
		t.Fatalf("legacy LARKSUITE_CLI_AUTH_PROXY must be stripped: %s", joined)
	}
	if strings.Contains(joined, "old-token") {
		t.Fatalf("stale LARKSUITE_CLI_USER_ACCESS_TOKEN must be stripped: %s", joined)
	}
	for _, want := range []string{"KEEP_ME=1", "LARKSUITE_CLI_PROXY_ENABLE=1", "LARKSUITE_CLI_USER_ACCESS_TOKEN=new-token"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in %s", want, joined)
		}
	}
}

func TestRunAppFeishu_LazyActivateAndExitCodePropagation(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell fixture is POSIX-only")
	}

	outFile := filepath.Join(t.TempDir(), "captured.txt")
	fakeBin := filepath.Join(t.TempDir(), "lark-cli")
	script := `#!/bin/sh
printf 'ARGS=%s\nPROXY=%s\nBRAND=%s\nAUTH_PROXY=%s\n' "$*" "$LARKSUITE_CLI_PROXY_ADDRESS" "$LARKSUITE_CLI_BRAND" "$LARKSUITE_CLI_AUTH_PROXY" > "` + outFile + `"
if [ "$1" = "fail-code" ]; then
  exit 7
fi
`
	if err := os.WriteFile(fakeBin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}

	var gotToken string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotToken = r.Header.Get("Authorization")
		if r.URL.Path != "/apps/cli/activate" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(daemonCLIAppActivateResponse{
			App:        "feishu",
			BinaryPath: fakeBin,
			Env: map[string]string{
				"LARKSUITE_CLI_PROXY_ENABLE":      "1",
				"LARKSUITE_CLI_PROXY_ADDRESS":     "http://127.0.0.1:41234",
				"LARKSUITE_CLI_BRAND":             "feishu",
				"LARKSUITE_CLI_USER_ACCESS_TOKEN": "multica-proxy-test",
			},
		})
	}))
	defer srv.Close()

	u, _ := url.Parse(srv.URL)
	t.Setenv("MULTICA_DAEMON_PORT", u.Port())
	t.Setenv("MULTICA_TOKEN", "mat_live_task")
	t.Setenv("LARKSUITE_CLI_AUTH_PROXY", "http://must-be-stripped")

	if err := runAppFeishu(nil, []string{"skills", "list"}); err != nil {
		t.Fatalf("runAppFeishu(skills list) failed: %v", err)
	}
	if gotToken != "Bearer mat_live_task" {
		t.Fatalf("daemon auth header = %q, want Bearer mat_live_task", gotToken)
	}
	got, err := os.ReadFile(outFile)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"ARGS=skills list", "PROXY=http://127.0.0.1:41234", "BRAND=feishu", "AUTH_PROXY=\n"} {
		if !strings.Contains(string(got), want) {
			t.Fatalf("captured child execution missing %q:\n%s", want, got)
		}
	}

	// Non-zero child exit code propagates via childExitError.
	err = runAppFeishu(nil, []string{"fail-code"})
	var exitErr *childExitError
	if !errors.As(err, &exitErr) || exitErr.code != 7 {
		t.Fatalf("expected childExitError(7), got %T %v", err, err)
	}

	// Blocked subcommands still fail closed while the managed proxy is active.
	if err := runAppFeishu(nil, []string{"config", "set"}); err == nil || !strings.Contains(err.Error(), "blocked") {
		t.Fatalf("expected hard block for config, got %v", err)
	}
}

func TestRunAppFeishu_FallsBackToLocalLarkCLIWhenNotAttached(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell fixture is POSIX-only")
	}

	outFile := filepath.Join(t.TempDir(), "captured.txt")
	binDir := t.TempDir()
	fakeBin := filepath.Join(binDir, "lark-cli")
	script := `#!/bin/sh
printf 'ARGS=%s\nPROXY=%s\n' "$*" "$LARKSUITE_CLI_PROXY_ADDRESS" > "` + outFile + `"
if [ "$1" = "fail-code" ]; then
  exit 9
fi
`
	if err := os.WriteFile(fakeBin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", binDir)
	t.Setenv("LARKSUITE_CLI_PROXY_ADDRESS", "")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(daemonCLIAppErrorResponse{
			Code:  "app_not_attached",
			Error: "Feishu / Lark is not attached to this agent for this run.",
		})
	}))
	defer srv.Close()

	u, _ := url.Parse(srv.URL)
	t.Setenv("MULTICA_DAEMON_PORT", u.Port())
	t.Setenv("MULTICA_TOKEN", "mat_live_task")

	// With no Connected App attached, the local lark-cli runs with its own
	// login state and keeps its normal subcommands.
	for _, args := range [][]string{{"auth", "status"}, {"config", "show"}, {"event", "+subscribe"}} {
		if err := runAppFeishu(nil, args); err != nil {
			t.Fatalf("runAppFeishu(%v) failed: %v", args, err)
		}
		got, err := os.ReadFile(outFile)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "ARGS="+strings.Join(args, " ")) {
			t.Fatalf("captured local lark-cli args missing %v:\n%s", args, got)
		}
		if !strings.Contains(string(got), "PROXY=\n") {
			t.Fatalf("local fallback must not inject managed proxy env:\n%s", got)
		}
	}

	// Non-zero local exit code propagates via childExitError.
	err := runAppFeishu(nil, []string{"fail-code"})
	var exitErr *childExitError
	if !errors.As(err, &exitErr) || exitErr.code != 9 {
		t.Fatalf("expected childExitError(9), got %T %v", err, err)
	}

	// Outside a daemon task, the command also runs the local lark-cli.
	t.Setenv("MULTICA_DAEMON_PORT", "")
	if err := runAppFeishu(nil, []string{"auth", "status"}); err != nil {
		t.Fatalf("runAppFeishu outside task failed: %v", err)
	}
}

func TestRunAppFeishu_NotAttachedWithoutLocalCLI(t *testing.T) {
	t.Setenv("PATH", t.TempDir())

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(daemonCLIAppErrorResponse{
			Code:  "app_not_attached",
			Error: "Feishu / Lark is not attached to this agent for this run.",
		})
	}))
	defer srv.Close()

	u, _ := url.Parse(srv.URL)
	t.Setenv("MULTICA_DAEMON_PORT", u.Port())
	t.Setenv("MULTICA_TOKEN", "mat_live_task")

	err := runAppFeishu(nil, []string{"skills", "list"})
	if err == nil || !strings.Contains(err.Error(), "not attached") || !strings.Contains(err.Error(), "no local lark-cli") {
		t.Fatalf("expected combined not-attached error, got %v", err)
	}
}

func TestRunAppList(t *testing.T) {
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		if r.URL.Path != "/apps/cli/list" || r.Method != http.MethodGet {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"apps":[{"toolkit_slug":"feishu","toolkit_name":"Feishu / Lark","provider":"multica_cli","server_name":"lark-cli","account_scope":"personal","level":"write","account_status":"connected"}]}`))
	}))
	defer srv.Close()

	u, _ := url.Parse(srv.URL)
	t.Setenv("MULTICA_DAEMON_PORT", u.Port())
	t.Setenv("MULTICA_TOKEN", "mat_list_token")

	if err := appListCmd.Flags().Set("output", "json"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = appListCmd.Flags().Set("output", "table") })

	if err := runAppList(appListCmd, nil); err != nil {
		t.Fatalf("runAppList json: %v", err)
	}
	if gotAuth != "Bearer mat_list_token" {
		t.Fatalf("auth header = %q, want Bearer mat_list_token", gotAuth)
	}
}
