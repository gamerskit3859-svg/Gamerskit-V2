# Signing in

Customers, staff and the owner share one account system, with three roles:

| Role       | What it opens                                                           |
| ---------- | ----------------------------------------------------------------------- |
| `customer` | Their own orders                                                        |
| `staff`    | The dashboard, except money, marketing, staff and the Claude connection |
| `admin`    | Everything                                                              |

Change a role under **Admin → Staff & Roles**. It counts at once, also for
someone who is signed in: the API reads the role from the database on every
dashboard request.

## Continue with Google

1. In the [Google Cloud Console](https://console.cloud.google.com) create OAuth
   credentials of the type _Web application_.
2. Add the redirect addresses `http://localhost:3000/auth/google/callback` and
   `https://gamerskitbd.com/auth/google/callback`.
3. Set the client id in both places. No client secret is needed.

```bash
# apps/web/.env.local (a build argument on the live server)
NEXT_PUBLIC_GOOGLE_CLIENT_ID=
# apps/api/.env (falls back to NEXT_PUBLIC_GOOGLE_CLIENT_ID)
GOOGLE_CLIENT_ID=
```

The website gets an access token from Google and hands it to
`POST /api/auth/oauth/google`. The API then asks Google who it belongs to and
whether it was made for this shop. It never takes a name or email from the
browser: anyone could then sign in as anyone. Without a client id the endpoint
answers `503`.

## Sessions

A sign-in lasts 30 days, in an HTTP-only cookie signed with `JWT_SECRET`.
Changing `JWT_SECRET` signs everybody out. It also means pasting the ad access
tokens (Admin → Marketing) and the Steadfast webhook token in again.
