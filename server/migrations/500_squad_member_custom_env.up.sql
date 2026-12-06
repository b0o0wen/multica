-- Per-member environment variables. squad_member.custom_env is layered over
-- agent.custom_env when the agent runs as a member of this squad, so one agent
-- can carry different settings in each squad it belongs to. Same shape and
-- default as agent.custom_env (migration 040): a JSON object, never NULL.
--
-- Values are secret material. They are readable only through the dedicated
-- member env endpoint (humans who manage both the squad and the agent, every
-- reveal audited); the squad member list exposes a key count, never the map.
ALTER TABLE squad_member ADD COLUMN custom_env JSONB NOT NULL DEFAULT '{}';
