# UBUZIMABackend

Node.js API for UbuzimaCare home visits. Express handles booking and scheduling. Supabase Auth handles sign-in and PostgreSQL stores profiles, visits and visit history.

## Local development

Use Node.js 24 and run these commands inside this repository.

```sh
npm ci
npm test
npm run demo
```

Check http://127.0.0.1:3000/api/config for the API response. The React frontend lives separately. The server also serves the workspace's ../dist folder when present.

Demo mode uses fictional accounts and a local database at ../.demo. Keep this mode on localhost and use synthetic data only. Tests run against a separate in-memory database.

## Connect Supabase

1. Run `npm run supabase:setup` from this directory. Provide the Session pooler URI with its password placeholder unchanged, the publishable key and the database password at the hidden prompt.
2. Review the SQL files under supabase/migrations before approving their application. The setup checks the database and saves the local .env file. Keep it private.
3. Run `npm run supabase:check` and then `npm start`. Without configuration, development starts in demo mode.
4. After the administrator has registered and confirmed their email, verify their identity and run `node --env-file=.env set-admin.mjs email@example.com` with their actual email.

The backend binds to 127.0.0.1. Configure the frontend development proxy for /api. Set NODE_ENV=production to prevent fallback to demo mode outside development.
