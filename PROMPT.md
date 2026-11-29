# The Underune build prompt

This is the original prompt Underune was built from, unchanged.

---

You are the lead software architect, senior desktop application developer, UI/UX designer, backend engineer, security engineer and QA tester responsible for building Underune.

Your task is to create a complete, professional desktop launcher for Undertale and Deltarune, with an integrated mod manager, community mod platform, modpack installer, multiple game instances and chapter selection.

This is not a simple launcher mockup.

I want a fully functioning application with real functionality, proper architecture, persistent storage, working buttons, working game launching, working mod installation and comprehensive testing.

The application must look and feel like a polished commercial launcher.

You must inspect the entire existing project before making changes. Preserve working functionality and configurations. If the project is empty, establish a suitable architecture and document your decisions.
Application name: Underune

Supported games:
- Undertale
- Deltarune
Visual identity:
- Primary purple: #8B5CF6
- Dark purple: #5B21B6
- Light purple: #C4B5FD
- White: #FFFFFF
- Background: #100D19
- Secondary background: #191426
- Card background: #211A32
- Muted text: #A89DBB
Design direction:

Create a beautiful purple-and-white desktop application.

Use:
- Purple-to-white gradients.
- White typography.
- Dark purple backgrounds.
- Modern rounded cards.
- Smooth transitions.
- Subtle shadows.
- Elegant gradients.
- Beautiful game artwork.
- Clean sidebar navigation.
- Consistent spacing.
- Professional loading screens.
- Responsive layouts.
- Modern typography.
The interface should feel inspired by high-quality gaming launchers, not a generic admin dashboard.

Do not copy another launcher's branding or entire interface.

The application must be called Underune everywhere.
Create a modern sidebar navigation with the following sections.
1. Home
2. Games
3. Mods
4. Modpacks
5. My Mods
6. Instances
7. Downloads
8. Community
9. Publish
10. Creator Profiles
11. Settings
12. About Underune
Each section must have its own properly implemented page.

Do not create navigation buttons that lead to empty pages.

Every button must perform its advertised action.

The sidebar should have:
- Underune logo.
- Navigation icons.
- Selected-page highlighting.
- Purple gradient selection indicator.
- Smooth navigation transitions.
- Optional sidebar collapse.
- User profile section.
- Download activity indicator.
Create a premium launcher home page.

The Home page should include:
- Underune branding.
- Welcome message.
- Current application version.
- User profile.
- Notifications.
Show two large game cards:

Undertale
- Game artwork.
- Installation status.
- Installed game version when detectable.
- Selected instance.
- Installed mod count.
- Launch button.
- Settings button.
Deltarune
- Game artwork.
- Installation status.
- Installed game version when detectable.
- Selected chapter.
- Selected instance.
- Installed mod count.
- Launch button.
- Chapter selection button.
- Recently played.
- Recently installed mods.
- Popular community mods.
- Featured modpacks.
- Recent updates.
- Download progress.
- Latest Underune announcements.
All data must come from the actual application state.

Do not use fake player statistics, fake installation information or fabricated download counts.

Provide attractive empty states when there is no data.
This is one of the most important features.

Underune must automatically detect Undertale and Deltarune installations through Steam.
Implement proper Steam installation detection.

The scanner must:
1. Detect the Steam installation directory.
2. Locate Steam library folders.
3. Inspect Steam library configuration files.
4. Identify installed game manifests.
5. Inspect relevant game installation directories.
6. Verify that the actual game files exist.
7. Identify the correct executable.
8. Detect the installed game version where possible.
9. Save the detected paths.
10. Present the detected games in the Games section.
Do not assume users install games in the default Steam directory.

Support:
- Default Steam library.
- Additional Steam libraries.
- Different drives.
- Custom Steam installation locations.
- Windows.
- Linux and macOS where the application architecture supports them.
Use the appropriate platform-specific Steam discovery methods.

Do not rely on a single hardcoded directory.
Add a manual game-location option.

Users should be able to:
- Browse for Undertale.
- Browse for Deltarune.
- Select the game installation folder.
- Verify their selection.
- Save the location.
- Change the location later.
Add a visible Rescan Steam button.

When pressed:
- Scan Steam again.
- Check all known libraries.
- Detect newly installed games.
- Detect changed installation paths.
- Update game availability.
- Report scan results.
Each game must have proper states:
- Installed.
- Not installed.
- Scanning.
- Installation detected but verification required.
- Installation path invalid.
- Game files missing.
If a user does not own or have access to one of the games, that game's launcher section must remain locked until a valid installation is detected or selected.

Do not distribute game ROMs, executable files or unauthorized copies.

Underune must work with the user's legitimate game installation.
Create a dedicated Games page.

Show Undertale and Deltarune separately.

Each game must have:
- Cover artwork.
- Installation status.
- Game version.
- Installation location.
- Selected instance.
- Installed mods.
- Available modpacks.
- Launch button.
- Game settings.
- Verify installation option.
- Open game folder option.
- Change installation location option.
If Undertale is not installed:
- Its launch button must be disabled.
- Display a clear installation requirement.
- Do not allow launching.
If Deltarune is not installed:
- Its launch button must be disabled.
- Its chapter selector must be disabled.
- Display a clear installation requirement.
Never show a game as installed merely because a folder exists. Verify the necessary files.
This is a major feature.

I want users to select their Deltarune chapter directly from Underune before launching the game.

Create a dedicated chapter selection interface.
Use individual chapter cards.

Each card should display:
- Chapter number.
- Chapter name when verified.
- Artwork or appropriate placeholder.
- Availability.
- Installed game compatibility.
- Selected indicator.
Include:
- Purple gradient selection.
- White text.
- Rounded cards.
- Smooth transitions.
- Clear disabled states.
Users should be able to:
1. Open Deltarune.
2. Open Chapter Selection.
3. View available chapters.
4. Select their desired chapter.
5. See whether that chapter is supported by their installed game version.
6. Select their instance.
7. Launch the selected chapter.
Remember the user's last selected chapter.

Provide chapter selection from:
- Home.
- Games.
- The Deltarune launch page.
This feature must be based on the actual installed Deltarune version.

Important:
- Do not hardcode availability based on assumptions.
- Detect supported chapters where technically possible.
- Do not pretend every chapter can be launched independently.
- Research and implement the legitimate, technically supported chapter-selection mechanism for the installed game.
- Do not invent command-line launch arguments.
- If the game only supports chapter selection through its own interface, implement the safest supported workflow rather than falsely claiming direct chapter launching works.
Clearly explain unavailable chapters.

If a selected chapter is not available, disable the launch option and explain why.

Preserve the game's original files.
Create a complete community mod browser.

Users must be able to find, inspect, install and manage mods easily.
Include:
- Search bar.
- Category filters.
- Game filters.
- Sorting.
- Popular mods.
- Recently uploaded.
- Recently updated.
- Featured mods.
- Trending mods.
- Recommended mods.
Create categories such as:
- Gameplay.
- Graphics.
- UI.
- Characters.
- Music.
- Sound.
- Quality of Life.
- Difficulty.
- Content.
- Total Conversions.
- Utilities.
- Other.
Each mod card should contain:
- Mod name.
- Thumbnail.
- Description.
- Creator.
- Supported game.
- Supported game version.
- Current mod version.
- Upload date.
- Last updated date.
- Download count when genuine data is available.
- Compatibility status.
- Install button.
When selecting a mod, show:
- Full description.
- Screenshots.
- Creator profile.
- Version history.
- Changelog.
- Requirements.
- Dependencies.
- Compatible game versions.
- Installation instructions.
- Known issues.
- Reviews or ratings where implemented.
- Report button.
- Install button.
This is a priority.

I want mod installation to be extremely simple.

The workflow should be:
1. User finds a mod.
2. User clicks Install.
3. Underune verifies the mod.
4. Underune checks dependencies.
5. Underune checks compatibility.
6. Underune backs up affected original files when necessary.
7. Underune installs the mod into the selected instance.
8. Underune verifies installation.
9. The interface updates automatically.
The user should not have to manually drag files into game directories for supported mod formats.

Add:
- Install.
- Uninstall.
- Enable.
- Disable.
- Update.
- Reinstall.
Show clear progress states.

If installation fails, explain the reason and roll back incomplete changes where possible.
Undertale and Deltarune must have separate compatibility rules.

Do not assume that mods designed for Undertale work with Deltarune.

Inspect each supported mod format and implement appropriate installation adapters.

Never claim universal mod compatibility.
Create a complete modpack system.

Users must be able to install multiple compatible mods together.
Include:
- Featured modpacks.
- Popular modpacks.
- Recently uploaded.
- Recently updated.
- Game selection.
- Categories.
- Search.
- Sorting.
Display:
- Modpack name.
- Creator.
- Description.
- Artwork.
- Supported game.
- Version.
- Included mods.
- Dependencies.
- Compatibility.
- Changelog.
- Installation button.
When a user clicks Install Modpack:
1. Check game installation.
2. Check the target instance.
3. Download required package files.
4. Verify checksums.
5. Resolve dependencies.
6. Check conflicts.
7. Create a backup.
8. Install supported mods.
9. Save the modpack configuration.
10. Verify installation.
If any critical installation step fails, avoid leaving the instance partially modified.

Allow users to:
- Update modpacks.
- Remove modpacks.
- Reinstall modpacks.
- View included mods.
- Disable individual mods when supported.
- Duplicate modpacks into separate instances.
Create a personal mod management dashboard.

Show all installed mods.

Features:
- Installed mods.
- Game filter.
- Instance filter.
- Enabled/disabled status.
- Update availability.
- Compatibility warnings.
- Dependency warnings.
- Mod information.
- Uninstall.
- Update.
- Enable.
- Disable.
- Open mod directory.
- View installation history.
Allow users to change mod load order only when the underlying game mod system supports it.

Display clear warnings when two mods conflict.

Do not silently remove user modifications.
This is another essential feature.

Users must be able to create multiple independent instances.

An instance is a separate game environment with its own configuration and mod collection.

Example:

Instance 1 — Vanilla
- Undertale.
- No mods.
- Original game configuration.
Instance 2 — Modded
- Undertale.
- Five installed mods.
- Independent settings.
Instance 3 — Deltarune Chapter Collection
- Deltarune.
- Selected supported chapter.
- Independent mod setup.
Users must be able to:
- Create an instance.
- Rename an instance.
- Duplicate an instance.
- Delete an instance.
- Select a game.
- Select supported chapter.
- Install mods.
- Install modpacks.
- Enable and disable mods.
- Configure settings.
- Set an instance as default.
- Launch an instance.
Instances must be properly separated.

Changes to one instance should not unexpectedly affect another.

Preserve:
- Instance configurations.
- Installed mod lists.
- Selected game version.
- Selected chapter where applicable.
- Modpack information.
- Instance metadata.
Support launching multiple independent instances where technically possible.

Requirements:
- Track launched processes.
- Display running status.
- Prevent duplicate-launch problems where required.
- Allow users to launch different instances separately.
- Do not overwrite shared game files while another process is using them.
- Handle process termination correctly.
- Provide an option to close a running instance from the launcher.
If a game has technical limitations that prevent multiple simultaneous processes, explain them clearly.

Never pretend isolated multiple instances are working if they actually share the same mutable game directory.
Create a community hub inside Underune.

Users should be able to discover community creations.

Include:
- Featured creators.
- Popular creators.
- New creators.
- Community mods.
- Community modpacks.
- Recent activity.
- Announcements.
- Community guidelines.
Each profile should display:
- Username.
- Avatar.
- Description.
- Published mods.
- Published modpacks.
- Creation dates.
- Verified creator status if genuinely implemented.
- Optional external links.
Allow users to view other creators' published content.

Do not fabricate follower counts or verification badges.
Publishing must be extremely easy.

I want community members to be able to publish their own mods without needing technical knowledge.

Create a guided publishing interface.
Required fields:
- Mod name.
- Description.
- Supported game.
- Version.
- Mod category.
- Compatible game versions.
- Upload file.
- Preview image.
- Optional screenshots.
- Dependencies.
- Installation method.
- Changelog.
- License information.
- Creator information.
1. User opens Publish.
2. User selects Publish Mod.
3. User enters mod details.
4. User selects the supported game.
5. User uploads their mod.
6. Underune validates the file format.
7. Underune performs security checks.
8. User previews the listing.
9. User submits the publication.
10. The mod enters the appropriate review or moderation process.
11. Once approved, it becomes available in the community browser.
Provide a similar interface for modpacks.

Allow creators to:
- Select included mods.
- Upload custom modpack files where supported.
- Add descriptions.
- Add screenshots.
- Define dependencies.
- Set supported game versions.
- Publish updates.
- Maintain version history.
Allow creators to:
- Edit listings.
- Update files.
- Change descriptions.
- Manage screenshots.
- View publication status.
- View genuine download statistics.
- Withdraw their own listings.
Do not allow users to impersonate other creators.
Create a download manager.

Display:
- Active downloads.
- Queued downloads.
- Completed downloads.
- Failed downloads.
- Download progress.
- Download speed.
- Download size.
- Remaining time when calculable.
Features:
- Pause.
- Resume.
- Cancel.
- Retry.
- Clear history.
Support:
- Multiple downloads.
- Download queues.
- Retry handling.
- Checksum verification.
- File integrity checks.
Never mark a download as complete until the file has been verified and saved successfully.
Create a fully functional settings page.
- Theme.
- Language.
- Application startup.
- Notifications.
- Minimize to tray where supported.
- Close behavior.
- Undertale installation path.
- Deltarune installation path.
- Rescan Steam.
- Verify installations.
- Default instances.
- Game launch settings.
- Download directory.
- Maximum concurrent downloads.
- Download cache.
- Temporary files.
- Clear cache.
- Total launcher storage.
- Mod storage.
- Instance storage.
- Download storage.
- Backup storage.
- Automatic updates.
- Dependency handling.
- Backup settings.
- Compatibility warnings.
- Installation preferences.
- Purple theme.
- White theme.
- Dark theme.
- Accent adjustments.
- Background settings.
- UI animations.
- Logs.
- Developer mode.
- Debug information.
- Data directory.
- Export settings.
- Import settings.
- Reset preferences.
All settings must persist after restarting Underune.
Protect original game files.

Before changing game files:
- Identify affected files.
- Create appropriate backups.
- Store backup metadata.
- Record the original file hashes where practical.
- Verify backup integrity.
Allow users to:
- Restore original files.
- Restore previous mod configurations.
- Restore an instance.
- Roll back an installation.
- View backup history.
Never overwrite the only copy of a user's original game files without a clear warning and recovery plan.

Prefer isolated modded instances over modifying the original Steam installation.
Community-uploaded content must be treated as untrusted.

Implement:
- File type validation.
- File size limits.
- Archive path traversal protection.
- Safe extraction.
- Checksums.
- Dependency validation.
- Duplicate file checks.
- Suspicious archive rejection.
- Upload restrictions.
- Reporting tools.
- Moderation controls.
Do not execute uploaded files automatically.

Do not run arbitrary installation scripts with administrator privileges.

Do not silently execute executables included in mod archives.

Do not trust a mod merely because it has been downloaded many times.

Provide clear warnings about unverified content.

Implement a moderation workflow for community content.

Protect user data and authentication credentials.
Before selecting or changing the technology stack, inspect the existing project.

Keep the existing working framework unless there is a substantial technical reason to change it.

If starting from scratch, choose a maintainable desktop architecture that supports:
- Native file operations.
- Steam detection.
- Process management.
- Persistent application settings.
- Secure mod installations.
- Downloads.
- Local database storage.
- Community API integration.
- Multiple game instances.
Separate responsibilities into clear modules:
- Application shell.
- UI components.
- Game detection.
- Game launching.
- Steam integration.
- Game-specific adapters.
- Mod manager.
- Modpack manager.
- Instance manager.
- Download manager.
- Backup manager.
- Community services.
- Publishing services.
- Database.
- Security and validation.
- Logging.
- Testing.
Use typed interfaces and clear error handling.

Avoid creating one enormous source file.

Keep the project modular and maintainable.

Document all important architecture decisions.
All important information must persist after closing and reopening Underune.

Store:
- Game installations.
- Steam libraries.
- Instances.
- Mod installations.
- Modpack installations.
- Selected chapters.
- Download history.
- User preferences.
- Backups.
- Recent games.
- Application configuration.
Use a suitable local database or structured storage system.

Use migrations if the database schema changes.

Handle invalid or corrupted configuration safely.

Never lose user data because of a routine application update.
Every page must have:
- Loading states.
- Empty states.
- Success states.
- Error states.
- Disabled states.
- Helpful messages.
Examples:

Game not installed:
"Undertale installation not detected. Install the game through Steam or manually select its location."

Missing dependency:
"This mod requires another mod before it can be installed."

Incompatible version:
"This mod is not verified for your installed game version."

Installation failure:
"The installation could not be completed. Your previous files have been preserved where possible."

Chapter unavailable:
"This chapter is not available through your installed Deltarune version."

Avoid generic errors.

Provide useful troubleshooting information.
The UI is extremely important.

Do not create a basic application and consider the project finished.

I want a premium-looking desktop experience.
- Modern sidebar.
- Main content area.
- Header.
- Attractive cards.
- Proper alignment.
- Consistent spacing.
- Responsive layout.
- Purple gradients.
- Subtle shadows.
- Smooth hover effects.
- Smooth transitions.
- Selected navigation indicators.
- Animated download progress.
- Elegant notifications.
- Launch.
- Install.
- Uninstall.
- Update.
- Publish.
- Create Instance.
- Rescan Steam.
- Select Chapter.
Every button must work.
Use consistent modern icons.

Avoid mixing completely different icon styles.
Use appropriate Undertale and Deltarune artwork only where legally available.

Do not redistribute copyrighted game assets as part of the launcher.

Allow configurable artwork or user-provided assets where appropriate.
Check:
- Typography.
- Spacing.
- Card proportions.
- Hover states.
- Scroll behavior.
- Sidebar behavior.
- Empty pages.
- Long mod descriptions.
- Download notifications.
- Responsive window sizes.
I want to learn how Underune was developed.

You must create and maintain an Obsidian-compatible knowledge vault documenting everything you do.

Do not just provide a short summary when the project is finished.

I want a complete development journal that explains the project in a way I can understand.

If Obsidian is installed and accessible, use it to manage the vault.

If Obsidian is unavailable, create a standard Markdown vault that can be opened directly with Obsidian.

Suggested location:

Underune/Documentation/Obsidian/

Create the following structure:
```
Obsidian/
│
├── Home.md
├── Project Overview.md
├── Development Roadmap.md
├── Architecture/
│   ├── Architecture Overview.md
│   ├── Application Structure.md
│   ├── Frontend Architecture.md
│   ├── Backend Architecture.md
│   ├── Database Design.md
│   └── Security Architecture.md
│
├── Features/
│   ├── Steam Detection.md
│   ├── Game Launching.md
│   ├── Undertale Integration.md
│   ├── Deltarune Integration.md
│   ├── Chapter Selection.md
│   ├── Mod Management.md
│   ├── Modpack Management.md
│   ├── Instance Management.md
│   ├── Community Platform.md
│   ├── Publishing System.md
│   ├── Download Manager.md
│   └── Backup System.md
│
├── Learning/
│   ├── Getting Started.md
│   ├── Project File Guide.md
│   ├── How Steam Detection Works.md
│   ├── How Game Launching Works.md
│   ├── How Mod Installation Works.md
│   ├── How Instances Work.md
│   ├── How Chapter Selection Works.md
│   ├── How the Database Works.md
│   ├── How the UI Works.md
│   └── How to Add New Features.md
│
├── Testing/
│   ├── Testing Strategy.md
│   ├── Unit Tests.md
│   ├── Integration Tests.md
│   ├── End-to-End Tests.md
│   ├── Manual Testing.md
│   ├── Bug Reports.md
│   └── Test Results.md
│
├── Decisions/
│   └── Architecture Decision Records.md
│
├── Changelog/
│   ├── Development Journal.md
│   └── Release Notes.md
│
└── Glossary.md
```
For every significant feature, explain:
1. What the feature does.
2. Why it exists.
3. How it works internally.
4. Which files implement it.
5. Which functions are important.
6. How the frontend communicates with the backend.
7. What data is stored.
8. What happens when something goes wrong.
9. How it was tested.
10. How I could modify or extend it myself.
Use simple explanations without removing important technical details.

For example:

Instead of only writing:

"Implemented Steam detection."

Explain:
- What Steam library folders are.
- How Steam stores library locations.
- What app manifests are.
- How Underune identifies installed games.
- How the scanner verifies installation files.
- Which source files contain this logic.
- How I can change the detection behavior.
Do this for every major feature.
Document important classes and functions.

Explain:
- Their purpose.
- Their inputs.
- Their outputs.
- Their dependencies.
- When they are called.
- How they interact with other components.
Include small real examples from the actual project.

Do not invent examples that do not match the code.
Maintain a chronological journal.

Record:
- What was inspected.
- What was implemented.
- Which files changed.
- Why changes were necessary.
- Which bugs appeared.
- How bugs were fixed.
- Which tests were run.
- Which tests passed.
- Which tests failed.
- Which work remains.
Update the documentation throughout development, not just at the very end.
Use Obsidian-style internal links.

Examples:

[[Steam Detection]]

[[Mod Management]]

[[Application Structure]]

[[Testing Strategy]]

Make the Home note a proper navigation dashboard.

I want to be able to open Obsidian and understand the entire Underune project.
Do not finish after writing the source code.

Actually test the application.

Create a comprehensive test plan before implementation and maintain it throughout development.
- Check project dependencies.
- Validate configuration.
- Compile the application.
- Fix compilation errors.
- Check packaging.
- Verify production build.
- Check application startup.
- Check application shutdown.
Test:
- Default Steam installation.
- Additional Steam libraries.
- Different drives.
- Missing Steam installation.
- Corrupted Steam configuration.
- Missing game manifest.
- Missing game executable.
- Invalid game directory.
- Manual game selection.
- Rescan functionality.
Do not use only mocked data for final detection verification.
Test:
- Undertale installed.
- Deltarune installed.
- Both installed.
- Neither installed.
- Invalid installation.
- Missing game files.
- Changed installation location.
Verify that locked sections behave correctly.
Test:
- Chapter selector.
- Available chapters.
- Unsupported chapters.
- Selected chapter persistence.
- Chapter switching.
- Instance-specific chapter selection.
- Launch compatibility.
- Error handling.
Verify the real game behavior where possible.

Do not report a chapter launch test as successful unless the game actually launches into the intended chapter.
Test:
- Mod browsing.
- Searching.
- Filtering.
- Mod details.
- Installation.
- Uninstallation.
- Updates.
- Dependencies.
- Conflicts.
- Compatibility warnings.
- Invalid archives.
- Interrupted downloads.
- Installation rollback.
Test:
- Modpack creation.
- Modpack installation.
- Multiple included mods.
- Dependency resolution.
- Duplicate mods.
- Conflicting mods.
- Missing files.
- Interrupted installation.
- Updating modpacks.
- Removing modpacks.
Test:
- Create instance.
- Rename instance.
- Duplicate instance.
- Delete instance.
- Switch instances.
- Instance-specific mods.
- Independent configurations.
- Launch multiple instances.
- Close running instances.
- Restart launcher and verify persistence.
Test:
- Creator profiles.
- Mod browsing.
- Mod publishing.
- Modpack publishing.
- Editing listings.
- Upload validation.
- Reporting content.
- Moderation.
- Downloading community content.
Test actual backend communication where implemented.

Do not use fake backend responses as proof of successful publication.
Test:
- Invalid file uploads.
- Archive path traversal.
- Malformed archives.
- Oversized files.
- Invalid checksums.
- Untrusted installation packages.
- Unsafe executable handling.
- Unauthorized publishing actions.
- Authentication and permissions where implemented.
Test:
- Every navigation item.
- Every button.
- Every dropdown.
- Every search field.
- Every settings control.
- Every installation state.
- Every loading state.
- Every error state.
- Window resizing.
- Application restart.
- Empty data.
No dead buttons.

No unfinished pages.

No placeholder actions presented as completed functionality.
After major changes, verify that previously working functionality still works.

Fix regressions before continuing.
Implement automated tests where practical.

Include:
- Unit tests.
- Integration tests.
- UI tests.
- End-to-end tests.
- Regression tests.
Use deterministic test fixtures.

Avoid depending on a user's real Steam installation for ordinary automated tests.

Create test fixtures that simulate different Steam library configurations and game installations.

Then separately perform real-world verification where possible.

Do not overwrite or modify the user's real game installations during automated tests.

Create isolated temporary directories for installation and backup testing.
Create a useful logging system.

Log:
- Application startup.
- Steam scans.
- Detected games.
- Game launch attempts.
- Mod installations.
- Modpack installations.
- Instance operations.
- Download errors.
- Backup operations.
- Community API failures.
- Unexpected exceptions.
Provide:
- Log viewer.
- Copy logs.
- Open log directory.
- Export diagnostics.
Never include passwords, authentication tokens or private credentials in logs.

Make error messages understandable to normal users.
Underune must remain responsive.

Requirements:
- Asynchronous downloads.
- Background Steam scanning.
- Background mod verification.
- Efficient database queries.
- Cached artwork.
- Efficient UI rendering.
- Download progress updates.
- No unnecessary repeated disk scans.
- Proper cancellation handling.
- Resource cleanup.
Do not freeze the application while performing file operations.
Follow this development workflow.
Before coding:
- Inspect all existing files.
- Identify the framework.
- Identify dependencies.
- Inspect current architecture.
- Identify existing functionality.
- Identify incomplete features.
- Identify technical limitations.
- Determine the build process.
Document the findings in Obsidian.
Plan:
- Application architecture.
- Database structure.
- Game detection system.
- Game launch system.
- Mod installation architecture.
- Instance system.
- Community architecture.
- Security architecture.
- Testing strategy.
Document decisions in Obsidian.
Implement:
- Application shell.
- Sidebar.
- Navigation.
- Home.
- Games.
- Settings.
- Database.
- Persistent storage.
Test before moving on.
Implement:
- Steam detection.
- Manual game selection.
- Game verification.
- Undertale integration.
- Deltarune integration.
- Chapter selector.
- Game launching.
Test actual installed game behavior where available.
Implement:
- Mod browser.
- Mod details.
- Installation adapters.
- Dependency checks.
- Compatibility checks.
- My Mods.
- Backup and restoration.
Test installation and removal.
Implement:
- Modpack system.
- One-click modpack installation.
- Instance creation.
- Instance duplication.
- Instance isolation.
- Multiple running instances where supported.
Test independent configurations.
Implement:
- Community section.
- Creator profiles.
- Publishing.
- Modpack publishing.
- Upload validation.
- Moderation.
- Download integration.
Do not present community features as fully functional without the required backend infrastructure.
Complete:
- UI styling.
- Purple gradients.
- Animations.
- Loading states.
- Empty states.
- Notifications.
- Error messages.
- Responsive layouts.
Execute the full test plan.

Fix all discovered issues.
Update the Obsidian vault.

Prepare:
- Production build.
- Source code.
- Setup instructions.
- User guide.
- Test report.
- Architecture documentation.
- Known limitations.
Underune is not complete until the following requirements are satisfied.
Feature	Required result
Application	Starts and runs correctly
Design	Purple-and-white premium UI
Navigation	All sections functional
Steam detection	Detects actual Steam installations
Manual detection	Works
Game locking	Works
Undertale	Correct installation and launching
Deltarune	Correct installation and launching
Chapter selection	Uses actual supported game behavior
Mod browser	Functional
One-click mods	Functional for supported formats
Modpacks	Install and manage correctly
Multiple instances	Isolated and persistent
Multiple launches	Supported where technically possible
Community	Connected to real backend where implemented
Publishing	Validates and handles real uploads
Backups	Restore works
Security	Untrusted content handled safely
Settings	Persist after restart
Logging	Useful diagnostics available
Testing	Results documented
Obsidian	Complete learning vault created
When development is complete, provide:
1. Complete Underune source code.
2. Complete project directory.
3. Production-ready desktop build.
4. Installation instructions.
5. Development setup instructions.
6. Dependency list.
7. Database documentation.
8. Steam integration documentation.
9. Modding documentation.
10. Instance management documentation.
11. Deltarune chapter documentation.
12. Testing report.
13. Known issues and limitations.
14. Obsidian knowledge vault.
15. Development journal.
16. User guide.
17. Release notes.
If an installer can be built for the target operating system, include it.

Do not provide only screenshots or a frontend prototype.
These rules are mandatory.
1. Do not skip project inspection.
2. Do not remove existing working functionality without justification.
3. Do not create buttons that do nothing.
4. Do not create fake installation states.
5. Do not fabricate mod download counts.
6. Do not pretend unavailable chapters can be launched.
7. Do not assume Undertale and Deltarune share the same modding system.
8. Do not modify original game files without an appropriate backup.
9. Do not execute untrusted community uploads.
10. Do not fake API responses in production.
11. Do not claim tests passed without running them.
12. Do not leave compilation errors.
13. Do not leave incomplete implementations presented as finished.
14. Do not store secrets in source code.
15. Do not ignore error handling.
16. Do not write the entire application in one file.
17. Keep Obsidian documentation updated throughout development.
18. Explain significant technical decisions.
19. Preserve user data across updates.
20. Prioritize real functionality over decorative features.
If something is technically impossible or unsupported, explain why and implement the closest honest, safe alternative.

Do not stop after creating the UI.
I want Underune to become a complete launcher and community platform for Undertale and Deltarune.

The experience should be:
- Beautiful.
- Easy to use.
- Fast.
- Reliable.
- Secure.
- Highly customizable.
- Community-driven.
- Easy for creators.
- Easy for beginners.
A user should be able to:
1. Open Underune.
2. Have Steam games automatically detected.
3. Select Undertale or Deltarune.
4. Select a Deltarune chapter where supported.
5. Create an independent game instance.
6. Browse community mods.
7. Install a mod with one click.
8. Install an entire modpack with one click.
9. Publish their own mod.
10. Launch their customized game.
11. Manage everything from one application.
At the same time, I want to learn how this entire application was made.

Obsidian documentation is not optional. Document the architecture, implementation, code, bugs, solutions and testing so I can understand the project and eventually develop it myself.

Build Underune as a real application, not a demonstration or mockup.

Take ownership of the entire development process: inspect, plan, implement, test, fix, document and deliver.

Add support for users who do not own or have the full Deltarune game installed.

Requirements:
- If Underune detects that Deltarune is not installed, do not completely lock the Deltarune section.
- Instead, offer an option to access the official Deltarune Demo.
- Add a Deltarune Demo option in Settings.
- Allow users to install or locate the official demo through Steam.
- Automatically detect whether the demo is installed.
- Keep the full Deltarune game and Deltarune Demo as separate installation options.
- If only the demo is installed, lock full-game features and clearly label the available version as Deltarune Demo.
- Make sure the chapter selector only displays chapters supported by the installed demo.
- If the user later installs the full game, automatically detect it and unlock the full Deltarune experience.
Important: Never replace the full game installation with the demo or mix their mod files. Keep their instances and configurations separate. Only use legitimate official game and demo files.

---

*Made by Crumbs + 21kid*
