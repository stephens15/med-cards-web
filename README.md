# Med Cards

A web app that keeps photos and details of medical cards **on your own device**. Add it to the iPhone Home Screen from Safari (iOS 16.4 or newer).

- Nothing is uploaded: there is no server, account or tracking, and the page is only allowed to talk to its own address.
- Never put real card photos or backup files in this repository. It is public.
- `js/` is the app, `ocr/` the text reader (Tesseract via tesseract.js-core 6.1.2, Apache-2.0), `sw.js` keeps it working offline.
- After changing any file, raise the number in `SHELL` in `sw.js`, or phones will keep the old version.
- `python3 tests/run.py [chromium|webkit]` runs every feature in a real browser, using made-up cards.
