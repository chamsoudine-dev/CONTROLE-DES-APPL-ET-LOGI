# Relais OAuth stateless Supabase (Control Center)

Ce Cloudflare Worker permet d'utiliser OAuth 2.1 + PKCE avec l'API Supabase Management sans exposer `SUPABASE_CLIENT_SECRET` dans le binaire client Control Center.

## Propriétés de sécurité
- **Stateless** : aucune base de données, aucun KV, aucun cookie, aucune journalisation des jetons.
- **PKCE préservé** : `code_verifier` est transmis par Control Center uniquement au moment de l'échange.
- **Loopback strict** : seules les `redirect_uri` `http://127.0.0.1` / `http://localhost` sont acceptées sur `/token`.

## Déploiement
1. Créez une OAuth App dans votre organisation Supabase (*Organization Settings → OAuth Apps*) avec l'URL de redirection locale (ex. `http://127.0.0.1:49152/callback`).
2. Déployez le Worker :
   ```bash
   cd scripts/supabase-oauth-relay
   npx wrangler secret put SUPABASE_CLIENT_ID
   npx wrangler secret put SUPABASE_CLIENT_SECRET
   npx wrangler deploy
   ```
3. Renseignez l'URL HTTPS du Worker, le `Client ID` et le port fixe (`49152`) dans Control Center → **Intégrations → Paramètres OAuth** (ou compilez avec `CC_SUPABASE_OAUTH_RELAY_URL` et `CC_SUPABASE_OAUTH_CLIENT_ID`).
