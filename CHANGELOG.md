# [2.13.0](https://github.com/Ddiidev/recordsaas/compare/v2.12.0...v2.13.0) (2026-12-08)


### Features

* **editor:** expand and refine take transitions ([02b7a68](https://github.com/Ddiidev/recordsaas/commit/02b7a68692b976adaa0d218d209dc0ae08981865))

# [2.12.0](https://github.com/Ddiidev/recordsaas/compare/v2.11.0...v2.12.0) (2026-12-08)


### Features

* **editor:** expand editing tools and export controls ([67f8e5c](https://github.com/Ddiidev/recordsaas/commit/67f8e5c423074e47896ffc82e04743ce4c6c9ba9))

# [2.11.0](https://github.com/Ddiidev/recordsaas/compare/v2.10.1...v2.11.0) (2026-12-07)


### Features

* **editor:** improve desktop workflows and MCP editing ([c882e98](https://github.com/Ddiidev/recordsaas/commit/c882e98a6f14116c61c7a7fc366185675a11a8c5))

## [2.10.1](https://github.com/Ddiidev/recordsaas/compare/v2.10.0...v2.10.1) (2026-12-07)


### Bug Fixes

* **desktop:** protect project and export files on failure ([3376658](https://github.com/Ddiidev/recordsaas/commit/33766580d4efc8e08e7f3027996d14ae34fdc699))

# [2.10.0](https://github.com/Ddiidev/recordsaas/compare/v2.9.0...v2.10.0) (2026-12-07)


### Features

* **desktop:** enable offline export and speed up startup ([9879a19](https://github.com/Ddiidev/recordsaas/commit/9879a196a99767dcb0a2e752eb554fc685bb053b))

# [2.9.0](https://github.com/Ddiidev/recordsaas/compare/v2.8.1...v2.9.0) (2026-12-02)


### Bug Fixes

* **logging:** resolve logs directory via Electron app.getPath('logs') ([27ddef7](https://github.com/Ddiidev/recordsaas/commit/27ddef7298b767b154d1f191c4bf29b5c26fb137))
* **recorder:** add DirectShow JPEG fallback preview for OBS Virtual Camera ([55aac9b](https://github.com/Ddiidev/recordsaas/commit/55aac9beda64a8c5daa8775b0560c22207816f52))


### Features

* **editor:** add 9:16 portrait screen zoom/pan and vertical webcam layout ([348d147](https://github.com/Ddiidev/recordsaas/commit/348d147cabe567cfc02f6da7d146ae0e507185aa))
* **editor:** add dynamic 0-32x speed control and apply-all confirmation ([8b3650e](https://github.com/Ddiidev/recordsaas/commit/8b3650eae3d74e926ca7d4cdc869865254e07d11))
* **mcp:** add local MCP editor bridge and audio silence detection ([92f7b1f](https://github.com/Ddiidev/recordsaas/commit/92f7b1f3d1a6ba04e4c9d2250706a5d5313235e3))

## [2.8.1](https://github.com/Ddiidev/recordsaas/compare/v2.8.0...v2.8.1) (2026-08-24)


### Bug Fixes

* **recorder:** remove unrelated code accidentally swept into cdc0788 ([771c57a](https://github.com/Ddiidev/recordsaas/commit/771c57ab81f83a7f1972c2966c99e9509ebef1ef))

# [2.8.0](https://github.com/Ddiidev/recordsaas/compare/v2.7.4...v2.8.0) (2026-08-24)


### Bug Fixes

* **recorder:** eliminate webcam/audio startup delay and fix mic/screen sync ([cdc0788](https://github.com/Ddiidev/recordsaas/commit/cdc07887eaecec4fc84411197d528e559a0ab33d))


### Features

* **editor:** add one-sided swap transitions ([21355cd](https://github.com/Ddiidev/recordsaas/commit/21355cd96e1e8df3c5e66deca87474ee1cafda52))

## [2.7.4](https://github.com/Ddiidev/recordsaas/compare/v2.7.3...v2.7.4) (2026-08-12)


### Bug Fixes

* **ci:** validate Windows audio helper without hardware ([d6621f4](https://github.com/Ddiidev/recordsaas/commit/d6621f40c494607baf20286cb9652c2cc55e4507))

## [2.7.3](https://github.com/Ddiidev/recordsaas/compare/v2.7.2...v2.7.3) (2026-08-12)


### Bug Fixes

* **ci:** install .NET 11 preview for system audio helper ([13ea7c6](https://github.com/Ddiidev/recordsaas/commit/13ea7c66ff683c9c75b66d092c1f8a63a21da1ed))

## [2.7.2](https://github.com/Ddiidev/recordsaas/compare/v2.7.1...v2.7.2) (2026-08-12)

## [2.7.1](https://github.com/Ddiidev/recordsaas/compare/v2.7.0...v2.7.1) (2026-06-24)


### Bug Fixes

* capture Windows screen by HMONITOR instead of ddagrab output index ([d3bff0a](https://github.com/Ddiidev/recordsaas/commit/d3bff0a583872bd19baa3537b82c250f2201892b))

# [2.7.0](https://github.com/Ddiidev/recordsaas/compare/v2.6.3...v2.7.0) (2026-06-22)


### Features

* **system-audio:** add missing native WASAPI provider and writer classes ([09a2bc8](https://github.com/Ddiidev/recordsaas/commit/09a2bc8155c7d60ace35ae21de3c1848eb87d1cc))

## [2.6.3](https://github.com/Ddiidev/recordsaas/compare/v2.6.2...v2.6.3) (2026-06-21)


### Bug Fixes

* restore registration of recording:get-screen-encoder-status IPC handler ([8c3b0b9](https://github.com/Ddiidev/recordsaas/commit/8c3b0b9db4fc656f624f71382b3eebea9de3dc9f))

## [2.6.2](https://github.com/Ddiidev/recordsaas/compare/v2.6.1...v2.6.2) (2026-06-21)


### Bug Fixes

* complete JSX syntax fix in AudioSettings ([fcad599](https://github.com/Ddiidev/recordsaas/commit/fcad599443dcd6189fa6752d28a859088e783701))

## [2.6.1](https://github.com/Ddiidev/recordsaas/compare/v2.6.0...v2.6.1) (2026-06-21)


### Bug Fixes

* resolve compilation issues after merge ([70bc439](https://github.com/Ddiidev/recordsaas/commit/70bc439125d56b9e6a7cbd35fb96d77455a27af3))

# [2.6.0](https://github.com/Ddiidev/recordsaas/compare/v2.5.10...v2.6.0) (2026-06-21)


### Bug Fixes

* align switch radius with controls ([dd092a3](https://github.com/Ddiidev/recordsaas/commit/dd092a3a15de37af38cb776bd881aee9ff28df46))
* clip switch track corners ([1026cb1](https://github.com/Ddiidev/recordsaas/commit/1026cb1b7218c9cee25a01b4d3263a91bc18fe60))
* refine switch thumb styling ([1f045e8](https://github.com/Ddiidev/recordsaas/commit/1f045e8d0765f28a9e6a4fcd5a7b20b194064fb7))
* restore switch track styling ([a5126ee](https://github.com/Ddiidev/recordsaas/commit/a5126ee3926217ec488809aa88481f8fe9677810))
* round switch inner track ([ac76bc4](https://github.com/Ddiidev/recordsaas/commit/ac76bc486a429e9939c4563d10a364c00d9f86fa))
* soften switch corner radius ([eb9ef38](https://github.com/Ddiidev/recordsaas/commit/eb9ef38c6ba6e7e79c5e4c445160521e5c8cfb56))


### Features

* add performance settings and recorder modal fixes ([07a64f9](https://github.com/Ddiidev/recordsaas/commit/07a64f9082426c71937af7d487feb5e42e0c3503))
* add project library save and import flow ([29c4913](https://github.com/Ddiidev/recordsaas/commit/29c49134bbed5763025dfc54894b2841be0560c8))
* improve Windows recording and webcam handling ([f274cb3](https://github.com/Ddiidev/recordsaas/commit/f274cb3089cdfc1bc2b9bb67d068a8f07b87ec9d))

## [2.5.10](https://github.com/Ddiidev/recordsaas/compare/v2.5.9...v2.5.10) (2026-06-19)


### Bug Fixes

* preserve system audio timeline during silence ([7ac3e4f](https://github.com/Ddiidev/recordsaas/commit/7ac3e4f435d8188e02ff154e2ce6f92c703ffe3e))

## [2.5.9](https://github.com/Ddiidev/recordsaas/compare/v2.5.8...v2.5.9) (2026-06-19)


### Bug Fixes

* use supported Windows build runner ([fcc4eca](https://github.com/Ddiidev/recordsaas/commit/fcc4eca2b59fa859b8ea771169851bcb1ba0027c))

## [2.5.8](https://github.com/Ddiidev/recordsaas/compare/v2.5.7...v2.5.8) (2026-06-19)


### Bug Fixes

* package Windows mouse tracking dependency ([1a17a2b](https://github.com/Ddiidev/recordsaas/commit/1a17a2bdf41665353244f0ac6c4f7d690cf3e08b))

## [2.5.7](https://github.com/Ddiidev/recordsaas/compare/v2.5.6...v2.5.7) (2026-06-19)


### Bug Fixes

* stabilize adaptive screen and system audio recording ([6d6c080](https://github.com/Ddiidev/recordsaas/commit/6d6c08083ee378ec02e2c2a436d5d6131df78a34))

## [2.5.6](https://github.com/Ddiidev/recordsaas/compare/v2.5.5...v2.5.6) (2026-06-11)


### Bug Fixes

* publish Windows recording and timeline seeking fixes ([7a1e2b1](https://github.com/Ddiidev/recordsaas/commit/7a1e2b1b0f14f70651f5e508748a365e6118c43a))

## [2.5.5](https://github.com/Ddiidev/recordsaas/compare/v2.5.4...v2.5.5) (2026-03-12)


### Bug Fixes

* **ci:** avoid GitHub API rate limits for binary setup ([#20](https://github.com/Ddiidev/recordsaas/issues/20)) ([3df2300](https://github.com/Ddiidev/recordsaas/commit/3df23008575fdb907615a5578ee0f5794e7aec03))

## [2.5.4](https://github.com/Ddiidev/recordsaas/compare/v2.5.3...v2.5.4) (2026-03-12)


### Bug Fixes

* stabilize recorder toolbar dropdown interactions ([#19](https://github.com/Ddiidev/recordsaas/issues/19)) ([1baa47b](https://github.com/Ddiidev/recordsaas/commit/1baa47b94cd695ceb552c4f3f8ae3a84a87d1d61))

## [2.5.3](https://github.com/Ddiidev/recordsaas/compare/v2.5.2...v2.5.3) (2026-03-12)


### Bug Fixes

* **ci:** retry linux release build and upgrade actions runtime ([#17](https://github.com/Ddiidev/recordsaas/issues/17)) ([2071e6b](https://github.com/Ddiidev/recordsaas/commit/2071e6b82d1737942d5f9a6c2615c4408c5ba103))

## [2.5.2](https://github.com/Ddiidev/recordsaas/compare/v2.5.1...v2.5.2) (2026-03-12)


### Bug Fixes

* **release:** publish public Linux installers and portable assets ([1064cec](https://github.com/Ddiidev/recordsaas/commit/1064cec68e131cbf1f48b8d34a52752fb17815ec))

## [2.5.1](https://github.com/Ddiidev/recordsaas/compare/v2.5.0...v2.5.1) (2026-03-10)


### Bug Fixes

* **release:** add @semantic-release/github plugin to create GitHub Releases ([#15](https://github.com/Ddiidev/recordsaas/issues/15)) ([d67c87e](https://github.com/Ddiidev/recordsaas/commit/d67c87e5db6553e6282b17bacbd1bdda329ae099))

# [2.5.0](https://github.com/Ddiidev/recordsaas/compare/v2.4.2...v2.5.0) (2026-03-10)


### Features

* refactor recorder page and fix cut region drag behavior ([525acc9](https://github.com/Ddiidev/recordsaas/commit/525acc937e59a64e5ba77d698e76d9371abb7468))

## [2.4.2](https://github.com/Ddiidev/recordsaas/compare/v2.4.1...v2.4.2) (2026-03-06)


### Bug Fixes

* **release:** trigger semantic-release build ([d3813b2](https://github.com/Ddiidev/recordsaas/commit/d3813b29912e9fc93e43110af8a2f20a7f2b3d95))

## [2.4.1](https://github.com/Ddiidev/recordsaas/compare/v2.4.0...v2.4.1) (2026-03-02)


### Bug Fixes

* **editor:** correct blur layering and stabilize webcam playback/export sync ([#13](https://github.com/Ddiidev/recordsaas/issues/13)) ([ad3cafc](https://github.com/Ddiidev/recordsaas/commit/ad3cafc472436a22cbe9eefa04b81fd4427e2ea2))

# [2.4.0](https://github.com/Ddiidev/recordsaas/compare/v2.3.0...v2.4.0) (2026-03-01)


### Features

* **export-progress:** align compact widget with system theme and primary pulse border ([435869c](https://github.com/Ddiidev/recordsaas/commit/435869ca2788ab224f6a5d89e236ed8ac95e9fc0))

# [2.3.0](https://github.com/Ddiidev/recordsaas/compare/v2.2.0...v2.3.0) (2026-02-26)


### Features

* save and import projects using `.rsproj` extension ([#10](https://github.com/Ddiidev/recordsaas/issues/10)) ([3b0e780](https://github.com/Ddiidev/recordsaas/commit/3b0e780612b194b2b68c44895475f35bbafc0630))

## [2.0.3](https://github.com/Ddiidev/recordsaas/compare/v2.0.2...v2.0.3) (2026-02-22)


### Bug Fixes

* **build:** regenerate app icons with correct dimensions for electron-builder ([#4](https://github.com/Ddiidev/recordsaas/issues/4)) ([2796139](https://github.com/Ddiidev/recordsaas/commit/2796139b38127a23dc28721b950aa1573df954ea))

## [2.0.2](https://github.com/Ddiidev/recordsaas/compare/v2.0.1...v2.0.2) (2026-02-22)


### Performance Improvements

* optimize video rendering pipeline — 2x faster on CPU, ~1.7x on GPU ([#3](https://github.com/Ddiidev/recordsaas/issues/3)) ([a2142d5](https://github.com/Ddiidev/recordsaas/commit/a2142d5e5f2a5ebe1a1bde0e4defc99ddeb4eb5e))

## [2.0.1](https://github.com/Ddiidev/recordsaas/compare/v2.0.0...v2.0.1) (2026-02-21)


### Bug Fixes

* **ci:** fix artifact upload glob pattern for upload-artifact@v4 ([#2](https://github.com/Ddiidev/recordsaas/issues/2)) ([86fdffe](https://github.com/Ddiidev/recordsaas/commit/86fdffeaccd068e9e3e2fa2ddb6b2241c76346da))

# [2.0.0](https://github.com/Ddiidev/recordsaas/compare/v1.2.6...v2.0.0) (2026-02-21)


* feat!: redesign recorder and editor UI with tooltips, home button, and transparency tweaks ([#1](https://github.com/Ddiidev/recordsaas/issues/1)) ([79845e0](https://github.com/Ddiidev/recordsaas/commit/79845e03b0aad557676b08962b7fb4824f197552))


### BREAKING CHANGES

* EditorPage now includes a Home button that closes the editor window and reopens the RecorderPage. This changes the window lifecycle behavior of the application.

# Changelog

All notable changes to this project will be documented in this file.
