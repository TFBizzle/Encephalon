# Encephalon

Encephalon is a public fork of [Infinitary](https://github.com/infinitary-labs/infinitary-apps), an open source desktop app that runs a first mate and a crew of AI agents on your own computers. Infinitary Labs, Inc. makes Infinitary and does not make or endorse Encephalon.

Encephalon keeps Infinitary's back end and behavior: the first mate, crew, tasks, cards, devices and sign-ins. It replaces the visual layer with its own look: the avatar and crew orbit, the window layout, the setup and sign-in screens and how cards look. The plan is in [`docs/encephalon/`](docs/encephalon/1-overview.md).

## Keeping up with Infinitary

Changes from Infinitary are merged into Encephalon on their own task branches, so Encephalon's look and Infinitary's updates both reach `main`. The steps and rules are in [`docs/encephalon/2-fork-and-workflow.md`](docs/encephalon/2-fork-and-workflow.md).

Infinitary's own documentation is kept under [`docs/`](docs/README.md) as the reference for how the app works. Its `CHANGELOG.md` and release notes are kept as history.

## Contributions

Encephalon does not take outside contributions. Pull requests from people outside the project are not accepted, and no contributor agreement applies. To report a security problem, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Build from source

Encephalon needs Node 24 or later and the pnpm version named in `package.json`.

A plain `pnpm dev` opens the same `encephalon` saved data as an installed Encephalon, which is apart from an Infinitary install's. To start with throwaway data, set `INFINITARY_USER_DATA_DIR` to an empty folder before you run it; a run isolated that way uses the separate `encephalon-dev` background labels.

```sh
git clone https://github.com/TFBizzle/Encephalon.git
cd Encephalon
pnpm install
pnpm dev
```

The pages under [`docs/`](docs/README.md) cover [local code signing](docs/local-code-signing.md) and the [saved data](docs/saved-data-compatibility.md) an app keeps.

## License

Infinitary's code and documentation are copyright Infinitary Labs, Inc. Encephalon's changes and additions are copyright TFBizzle. Both are licensed under the [MIT License](LICENSE), and the license is kept whole. [NOTICE](NOTICE) identifies separately licensed components and credits.
