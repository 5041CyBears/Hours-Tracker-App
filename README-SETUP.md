5041 Hours Tracker — Public Dashboard + Private Admin
====================================================

This patch changes the Hours Tracker to use Cloudflare D1 with:

- Student logging categories managed from the database
- Public overall student leaderboard using abbreviated names only
- Public program-wide totals by activity, never broken down publicly by student
- Password-protected administrator page with full student-specific breakdowns
- Administrator user management and PIN reset tools
- Administrator activity-category management so new categories can be added later without editing website code

Initial activity categories
---------------------------
FRC Meeting
FTC Meeting
Outreach
Lego Mentoring
Fundraising
Remote Work

1. Run the D1 setup SQL
-----------------------
Open Cloudflare > D1 > 5041-hours > Console.
Paste and execute d1-setup.sql once.

2. Add two Worker secrets
-------------------------
In Workers & Pages > 5041-hours-api > Settings > Variables and Secrets, add:

ADMIN_PASSWORD
- Choose a long administrator password.
- This is what you will type on admin.html.

ADMIN_SESSION_SECRET
- Use a separate long random value, preferably 32+ random characters.
- Do not use the same value as ADMIN_PASSWORD or PIN_SECRET.

Keep the existing PIN_SECRET unchanged.

3. Replace the Worker code
--------------------------
Replace the current 5041-hours-api Worker code with worker.js from this patch.
Save and Deploy.

The Worker now exposes only these public data views:

GET /users
- active users as numeric IDs + abbreviated display names
- full names are not returned

GET /activities
- active activity categories

POST /hours
- verifies the selected user ID + PIN and saves an entry

GET /public/stats?start=YYYY-MM-DD&end=YYYY-MM-DD
- abbreviated overall leaderboard
- program-wide totals by activity
- no individual activity breakdowns

Administrator endpoints require a short-lived signed bearer token obtained through /admin/login.
The login token expires after 8 hours and is stored only in sessionStorage, so closing the browser/tab session removes it locally.

4. Replace/add GitHub Pages files
---------------------------------
Replace:
- index.html
- report.html
- styles.css
- config.js
- app.js
- report.js

Add:
- admin.html
- admin.js

Keep your existing assets folder, including assets/5041logo.png.

5. Test
-------
Student logging:
- name dropdown shows first name + last initial
- activity dropdown shows the six initial categories
- wrong PIN fails
- correct PIN saves an entry

Public report.html:
- shows overall leaderboard only
- shows aggregate totals for FRC Meeting / FTC Meeting / Outreach / Lego Mentoring / Fundraising / Remote Work
- does not expose an individual's category details or detailed entries

Admin admin.html:
- requires ADMIN_PASSWORD
- shows full student names and detailed entries
- shows per-student activity breakdowns
- can add/deactivate activity types
- can add/deactivate users
- can reset PINs
- can hide/show a user on the public leaderboard

Privacy note
------------
The public leaderboard uses first name + last initial and overall total hours only. Activity/category totals are aggregated across the entire program. A per-user visibility toggle is included so a student can be removed from the public leaderboard without deleting their private hours records.

This technical design does not by itself determine FERPA compliance. Keep the public leaderboard consistent with district directory-information policy/opt-outs and restrict administrator credentials to authorized personnel. For stronger staff authentication later, replace the shared administrator password with district Google SSO / Cloudflare Access.
