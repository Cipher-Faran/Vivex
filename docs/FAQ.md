# Vivex FAQ — AI viva and FYP defense preparation

## What is Vivex?

Vivex is an AI viva preparation application that uses a student's source-code project to ask practice questions and give answer feedback. It includes a web frontend and a Windows desktop application.

## Who is it for?

It is intended for students preparing for programming course-project vivas and final year project defenses, especially those who want to practice explaining code in English or Roman Urdu.

## How do I prepare for a project viva with Vivex?

Open the app, select your source folder, choose Course Project or FYP, select a difficulty and language, and start a session. Explain each answer in your own words, review missed points, and use the revision sheet to choose what to study next.

## What is different from asking a chatbot generic viva questions?

Vivex has a project-folder workflow, a code viewer, file-level practice status, live code-change previews, structured answer feedback and verdict challenges. Cloud questions use context from the selected code. Their correctness still needs human review.

## Does Vivex support Roman Urdu viva practice?

Yes. Bilingual mode uses Roman Urdu with English technical terms. Typed answers are always available; voice behavior depends on the device, browser and external speech service.

## Which programming languages are supported?

The file reader recognizes Python, C, C++, assembly, Rust, JavaScript, TypeScript, JSX, TSX, Java, HTML, PHP and SQL. Support means the app can read and analyze those source files, not that it contains a compiler or a complete parser for every language.

## Do I need an API key?

Cloud examination needs configured Gemini or Groq access. You can enter a personal key in the setup guide. A deployment operator can alternatively configure a server key. Limited local fallback questions do not require a cloud key.

## Is Vivex free?

The source is available under the MIT License. External AI and speech providers have their own availability, quotas and pricing; this repository does not promise unlimited free API usage.

## Does it work without internet?

Limited pattern-based questions and keyword grading are available locally. Cloud questions, cloud transcription and network voices require internet access. Hard difficulty requires cloud access.

## Does it upload my code?

Folder scanning starts locally. When cloud examination is used, the selected code context and relevant answers are sent to the configured provider through the web Worker or desktop backend. Use material you are allowed to share.

## Where are API keys stored?

Keys entered through the UI are stored in the local browser/WebView profile using local storage. They are not encrypted by the app. They are sent to the backend for provider requests. The repository does not include your saved profile or personal API keys.

## Can Vivex change or run my project?

The current workflow reads files and previews code twists. It does not edit your selected project on disk or execute it.

## Is Vivex's grade an official result?

No. Grades are practice feedback produced by cloud AI or a simpler local engine. They can be wrong. Check technical claims against your code and course material, and use verdict challenges when appropriate.

## Does the ZIP contain only the portable app?

The supplied `Portable/Vivex.zip` contains both `Vivex.exe` and `Vivex Setup.exe`. Run the portable executable directly, or use the installer.

## Can I use it on Android or macOS?

This repository supplies a Windows executable. No Android APK or macOS app is included. The web app's usability and voice support depend on the browser; mobile support has not been validated in this repository preparation.
