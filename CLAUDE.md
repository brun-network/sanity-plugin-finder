# @brun-network/sanity-plugin-finder

Follow the shared [contributing guide](https://raw.githubusercontent.com/brun-network/.github/main/CONTRIBUTING.md): commits, pull requests, merging, changelog, releases.

- `npm run check` must pass before a pull request.
- Every change goes through a pull request, merged with a merge commit once CI is green.
- No Claude signature in a commit, merge commits included, nor in a pull request. CI refuses signed commits.
- Name branches `type/short-summary`, never with "claude". CI checks it. Delete a branch once it is merged.
- Every merge is published on npm at once. End every pull request with `npm run release`: it makes the commit of the next version, and CI asks for it.
