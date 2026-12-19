# WORD PARTY

QR-based anonymous word-cloud game for event hosts. Includes separate host, TV/screen, and guest pages, moderation, and optional AI humor generation.

## Local start

1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env` (optional for AI).
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

## Deploy to Render

- Create a new **Web Service** from this GitHub repository.
- Build command: `npm install`
- Start command: `npm start`
- Runtime: Node.
- Add `OPENAI_API_KEY` as a secret environment variable to enable AI generation.
- Optional: set `OPENAI_MODEL` (default `gpt-4o-mini`).

## Pages

- `/` — create an event
- `/host?code=XXXXXX` — host dashboard (private host token stored in sessionStorage)
- `/screen?code=XXXXXX` — TV/projector display
- `/join?code=XXXXXX` — guest submission page

## Important prototype limitations

- Sessions are stored in server memory. Restarting/redeploying the service clears active sessions.
- This starter is intended for testing, not production security or guaranteed 500-person scale. Add persistent storage, rate limiting, abuse controls, stronger host authentication, and load testing before public commercial use.
- The QR image currently uses a third-party QR image endpoint. For privacy-sensitive production use, generate QR codes locally in the browser.
- AI-generated suggestions enter moderation as pending and are never published automatically.
- Guest submissions are anonymous at the application level; hosting/network infrastructure may still process connection metadata.
