# Satwik Shop

1. Install Node.js 18+ from nodejs.org
2. In this folder run:  npm install
3. Copy .env.example to .env and fill it in (Razorpay keys, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD)
4. Start:               npm start
5. Open:                http://localhost:3000        Admin: http://localhost:3000/admin.html

## Accounts
- Customers sign up / log in from the shop. They must be logged in to place an order and can see "My orders".
- The admin account is created automatically from ADMIN_EMAIL and ADMIN_PASSWORD in .env the first time the server starts.
  Log in at /admin.html to see orders, change status (confirmed, shipped, delivered...) and edit prices or hide products.
- To change the admin password: delete the admin entry in data/users.json, edit ADMIN_PASSWORD in .env, restart.
- Passwords are stored hashed (scrypt). Never share .env or data/users.json.
- Set SESSION_SECRET to a long random text, otherwise everyone is logged out on each restart.

## Other
Products: data/products.json    Photos: public/images    Orders: data/orders.json    Users: data/users.json
WhatsApp number: public/app.js (WHATSAPP line)
Razorpay: see the keys in .env.example. Optional webhook: https://YOUR-SITE/api/razorpay-webhook
