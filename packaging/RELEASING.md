# Releasing

1. Set the version in `package.json`, `omarchy/manifest.json` and `packaging/aur/PKGBUILD`, and the date in `CHANGELOG.md`.
2. Run `npm test`, commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. Create the GitHub release from the tag with the changelog entry.
4. AUR (needs an account with an SSH key): clone `ssh://aur@aur.archlinux.org/gemini-dictate.git`, copy
   `packaging/aur/PKGBUILD` into it, run `updpkgsums` and `makepkg --printsrcinfo > .SRCINFO`, test with
   `makepkg -si`, then commit and push both files.
