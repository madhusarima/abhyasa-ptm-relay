# Put the PTM app on Hostinger (PHP + MySQL, no extra cost)

This version needs only the PHP and MySQL that come with Hostinger Premium. Live screens refresh every few
seconds by themselves. Everything the server needs is in the `hostinger/` folder.

## 1. Make the address
hPanel, then Domains, then **Subdomains**: create `ptm` for `abhyasahub.com`. Note the folder it uses
(usually `public_html/ptm`).

## 2. Make the database (free)
hPanel, then Databases, then **Management**: create a MySQL database, a user and a password. Write down the
three values and keep them private.

## 3. Upload the app
Open **File Manager**, go into the subdomain's folder, and upload the contents of `ptm-hostinger.zip`
(or the `hostinger/` folder), then extract it so that `index.html`, `api`, `assets`, `core` and `install`
sit directly in that folder, together with the file `.htaccess`.
(Turn on "show hidden files" if you cannot see `.htaccess`.)

## 4. Install, once
Open `https://ptm.abhyasahub.com/install/`, type the database name, user, password and an office PIN
(6 to 10 digits), and press Install. Then **delete the `install` folder** in File Manager.

## 5. Check
- `https://ptm.abhyasahub.com/api/health` shows `{"ok":true}`.
- Open the site, choose Office, sign in with the office PIN, tick Show PINs to see the 16 teacher desk PINs.
- Do the practice run in the README, then use **Clear test data** before loading the real student list.

## Updating later
Upload the changed files over the old ones. Never delete `core/config.php` (it holds your database details
and office PIN). If you use Hostinger's Git feature, `config.php` is kept out of Git on purpose.

## Good to know
- **Busy day:** about 3 to 5 seconds can pass between a teacher's tap and a parent's screen changing. The
  countdown itself is exact, because it is counted from the server's clock.
- **Hosting limits:** shared hosting has a resource limit. If many hundreds of parents keep the page open at
  once, ask Hostinger support to check your limits before the PTM day.
- **Back up:** in hPanel, open phpMyAdmin and export the database before and during the PTM day.
