VIVEX - COMPLETE PACKAGE
========================

This folder has everything: the installer, the portable zip, the exe, and the
full source code.

FOLDER LAYOUT
-------------
Setup\Vivex Setup.exe   -> Windows installer (wizard). Double-click it.
Portable\Vivex.exe      -> Runs without installing.
Portable\Vivex.zip      -> The same exe, zipped for sharing.
Code\                   -> Full source code (website + desktop app).

HOW TO INSTALL
--------------
1. Open the "Setup" folder.
2. Double-click "Vivex Setup.exe".
3. Click Next in the wizard. The app installs.
4. A Vivex icon appears on the desktop. Open the app from it.

Portable way: put "Portable\Vivex.exe" anywhere and run it.

ABOUT THE WINDOWS "RUN ANYWAY" MESSAGE
--------------------------------------
This app has no digital signature, because there is no certificate. So Windows
SmartScreen may show a warning the first time. Click "More info", then
"Run anyway". The warning shows only once.

HOW TO BUILD FROM SOURCE (for developers)
-----------------------------------------
Open a terminal in the Code folder:

  bun install
  bun run build

To build the Windows exe, you need Rust and the Tauri tools:

  cd src-tauri
  cargo tauri build

The installer script is Code\installer\Vivex-Setup.nsi (run it with NSIS).

HOW THE APP WORKS
-----------------
- Enter the API key in the app Settings (Gemini). For backup, add a Groq key.
- "Bilingual" = Roman Urdu voice (ur-PK-AsadNeural).
- "English" = English only voice (en-US-AndrewMultilingualNeural).
- The voice needs internet. Without internet, the device voice is used.

NOTE
----
The app was not run and tested on Windows. On first run, check the voice,
the questions and the grading.
