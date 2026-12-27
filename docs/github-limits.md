# GitHub limits that apply here

Read from docs.github.com on 2026-12-22. The repository is public. The state is kept in a second, private repository, the **Backend**.

- **Actions minutes**: "GitHub Actions usage is free for standard GitHub-hosted runners in public repositories". No minute cap is stated for public repos.
- **Job time**: at most 6 hours per job; a job that hits the limit is cancelled.
- **Actions terms**:
  - Not allowed: activity that places a burden on GitHub's servers that is "disproportionate to the benefits provided to users", and using Actions as a CDN.
  - Use must relate to the "production, testing, deployment, or publication of the software project".
  - "Excessive usage may result in the restriction of access to GitHub-hosted runners". No number is given.
  - **That is why the first full IPA read runs locally, and daily runs are capped at 1,000 IPA reads.**
- **Release assets**: "There is no limit on the total size of a release, nor bandwidth usage". No anonymous download rate limit is documented.
- **Pages**: no longer used. The site is served by a Cloudflare Worker (limits in the README, "Setting up Cloudflare").
- **Repository size**: "ideally less than 1 GB, and less than 5 GB is strongly recommended". Files over 50 MiB give a warning, and files over 100 MiB are blocked.
  - The `publish` branch keeps history, so each run's report prints the repository size. If it nears 1 GB, squash the `publish` history.
  - A private repository has the same size guidance, so the **Backend** should stay under 1 GB. The run report does not print its size; check it on GitHub.
  - The facts store (`ipa-facts/` in the **Backend**, 8.8 MB for 18,215 IPAs after the seed) is split into 16 files, so none nears the file limit as it grows, and each is written in a stable sorted order so git stores only small daily differences.
  - A full build's publish folder was 33 MB (33 Source Files, 4,478 apps), well under the limits.
  - App icons add at most about 100 MB to the **Backend** (one per **App**, about 3,400) and only the ones a Source File uses to `publish`. Every **Entry** in the Aggregate Repo of 2026-12-26 had an icon of its own, so none was used there. Git stores an unchanged icon once.
