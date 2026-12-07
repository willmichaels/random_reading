# stochastic reader

A web app for saving links to read later and picking one at random. Log in to sync across devices.

## Features

- **Links** — Save links with notes and organize them into lists (a link can be in several lists).
- **Article selector** — Pick a random link, filtered by:
  - **From**: all links, or specific lists (links in *any* of them, or in *all* of them)
  - **Exclude**: skip anything in certain lists
  - **Added**: only links added more than / within the last N days, weeks, or months
- **Presets** — Save a filter combination as a one-click button (e.g. "Physics or Math, not Fiction, added over a month ago").
- **Currently reading**, **Link posts**, and **Log** — Track what you're reading and what you've read.

## Local development

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python dev_server.py
```

Then open http://localhost:8000. Locally, accounts and data are stored as JSON in `data/`; when logged out, data lives in the browser's localStorage.
