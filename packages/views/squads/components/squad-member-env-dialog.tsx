"use client";

import { useMemo, useState } from "react";
import { api } from "@multica/core/api";
import type { SquadMember } from "@multica/core/types";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@multica/ui/components/ui/alert-dialog";
import { useT } from "../../i18n";
import { EnvVarEditor, type EnvVarEditorSource } from "../../agents/components/tabs/env-var-editor";

// Edits one squad member's own environment variables through the shared env
// editor. The member row carries only a key count, so nothing is fetched
// until the user reveals inside the editor — each reveal is audited
// server-side.
export function SquadMemberEnvDialog({
  squadId,
  member,
  memberName,
  onClose,
  onSaved,
}: {
  squadId: string;
  member: SquadMember;
  memberName: string;
  onClose: () => void;
  // Called after a successful save so the owner refreshes the member list and
  // its key count.
  onSaved: () => void;
}) {
  const { t } = useT("squads");
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const source = useMemo<EnvVarEditorSource>(
    () => ({
      keyCount: member.custom_env_key_count ?? 0,
      reveal: async () =>
        (await api.getSquadMemberEnv(squadId, member.member_id)).custom_env,
      save: async (env) =>
        (await api.updateSquadMemberEnv(squadId, member.member_id, {
          custom_env: env,
        })).custom_env,
    }),
    [squadId, member.member_id, member.custom_env_key_count],
  );

  // A dirty editor is only left through the discard confirmation, so closing
  // can never drop unsaved variables without the user saying so.
  const requestClose = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) requestClose(); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t(($) => $.member_env_dialog.title)}</DialogTitle>
            <DialogDescription>
              {t(($) => $.member_env_dialog.description, { name: memberName })}
            </DialogDescription>
          </DialogHeader>

          <EnvVarEditor
            source={source}
            intro={
              <p>{t(($) => $.member_env_dialog.scope_hint, { name: memberName })}</p>
            }
            onDirtyChange={setDirty}
            onSaved={onSaved}
          />

          <DialogFooter>
            <Button variant="outline" onClick={requestClose}>
              {t(($) => $.member_env_dialog.close)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirmDiscard && (
        <AlertDialog open onOpenChange={(open) => { if (!open) setConfirmDiscard(false); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t(($) => $.discard_changes_dialog.title)}</AlertDialogTitle>
              <AlertDialogDescription>
                {t(($) => $.member_env_dialog.discard_description)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t(($) => $.discard_changes_dialog.keep_editing)}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onClose}>
                {t(($) => $.discard_changes_dialog.discard_button)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
