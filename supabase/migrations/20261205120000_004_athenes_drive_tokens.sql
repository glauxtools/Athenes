-- SPDX-License-Identifier: GPL-3.0-or-later
-- Migração 004: autorização do Google Drive guardada no servidor (refresh token CIFRADO).
--
-- O servidor do Athenes (cloud-server.mjs) grava e lê esta tabela com o JWT do próprio usuário,
-- então a RLS abaixo garante que cada pessoa só alcança a própria linha. O conteúdo de
-- token_cifrado é AES-256-GCM com a chave ATHENES_DRIVE_TOKEN_KEY, que fica só em
-- private/athenes.env: quem lê a tabela (ou um backup dela) sem essa chave não obtém o token.

CREATE TABLE IF NOT EXISTS public.drive_tokens_athenes (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_sub TEXT,
  token_cifrado TEXT NOT NULL,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.drive_tokens_athenes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'drive_tokens_athenes' AND policyname = 'Somente o dono'
  ) THEN
    CREATE POLICY "Somente o dono"
      ON public.drive_tokens_athenes
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

REVOKE ALL ON public.drive_tokens_athenes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.drive_tokens_athenes TO authenticated;
