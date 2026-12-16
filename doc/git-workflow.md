# Git Workflow — FreeModel Picker

> A safe feature-development workflow — avoid conflicts and keep `main` clean.

---

## 🌳 General principles

- **Never develop directly on `main`** — `main` stays clean and stable.
- **One feature = one branch** — fully isolated work.
- **Only merge into `main` once the feature is tested.**
- **Always update your branch from `main`** (not the other way around).

---

## 🚀 Step-by-step workflow

### 1️⃣ Create a branch for the new feature

```bash
cd free-llm-picker

git switch main
git pull                              # pull the latest main
git switch -c exp/<feature-name>      # create a branch
```

Examples:

```bash
git switch -c exp/streaming
git switch -c exp/new-tool-filter
git switch -c exp/ui-improvement
```

### 2️⃣ Develop — commit as often as you like

```bash
# Edit code...
git add <file>
git commit -m "wip: add streaming skeleton"

# Fix a bug...
git commit -m "fix: handle connection timeout"

# Feature complete...
git commit -m "feat: complete streaming implementation"
```

> **Tip:** Use commit-message prefixes (`wip:`, `fix:`, `feat:`) to make changes easy to categorize.

### 3️⃣ Sync with main — avoid conflicts

While developing, occasionally bring in the latest changes from `main`:

```bash
git fetch origin              # fetch remote state
git merge origin/main         # merge the new main into your branch
```

**When should you merge main into your branch?**

- Right before merging the feature into `main`
- When a shared file was changed on `main`
- Every 2–3 days for long-running features

### 4️⃣ Merge the feature into main — once tested

```bash
git switch main
git pull                              # latest main

git merge --squash exp/<feature-name> # squash all commits into a single one
git commit -m "feat: <feature-name>"

git push                              # push to remote
```

### 5️⃣ Clean up the branch

```bash
git branch -d exp/<feature-name>            # delete locally
git push origin --delete exp/<feature-name> # delete remote (if pushed)
```

---

## ⚔️ When a conflict happens

```bash
git merge origin/main
# CONFLICT in src/provider.ts
```

### Resolve with VS Code (recommended)

1. Open the conflicted file.
2. VS Code shows inline options:
   - **Accept Current** — keep your code
   - **Accept Incoming** — take code from main
   - **Accept Both** — keep both
   - Edit manually if needed
3. After resolving:

```bash
git add .
git commit -m "merge: resolve conflict in <file>"
```

### Resolve in the terminal

The conflicted file contains markers:

```
<<<<<<< HEAD        (your code)
[...]
=======
[...]
>>>>>>> main        (code from main)
```

Fix the content, remove the markers, then `git add` + `git commit`.

---

## 📊 A real-world timeline

```
Day 1:  git switch -c exp/provider-rewrite
        edit provider.ts → commit "wip: provider rewrite"

Day 2:  git fetch && git merge origin/main
        keep editing → commit "fix: edge case handling"

Day 3:  git fetch && git merge origin/main
        tests pass → commit "feat: finalize provider"

        git switch main
        git merge --squash exp/provider-rewrite
        git commit -m "feat: rewrite provider with streaming"
        git push
        git branch -d exp/provider-rewrite
```

---

## 📌 Quick reference

| Step | Command |
|------|---------|
| **Create branch** | `git switch main && git pull && git switch -c exp/xxx` |
| **Commit** | `git add . && git commit -m "..."` |
| **Update** | `git fetch && git merge origin/main` |
| **Merge (done)** | `git switch main && git pull && git merge --squash exp/xxx && git commit -m "..."` |
| **Push** | `git push` |
| **Delete branch** | `git branch -d exp/xxx` |

---

## 💡 Tips

- **1 branch = 1 feature** — don't mix several features in the same branch.
- **Clear commit messages** — use the `wip:`, `fix:`, `feat:` prefixes.
- **Pull requests** — if you use GitHub, push the branch and open a PR for review before merging into `main`.
