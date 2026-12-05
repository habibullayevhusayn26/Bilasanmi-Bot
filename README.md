# Bilasanmi-Bot

## Natijalar kartasi

`📊 Natijalarim` kartasi Puppeteer orqali 1122×1402 PNG sifatida yaratiladi. Fon rasmi `assets/natijalarim_bg.png` ichida, Poppins Bold va ExtraBold shriftlari esa `assets/fonts/` ichida saqlanadi. Profil rasmi Telegram’dan olinadi; mavjud bo‘lmasa, ismning bosh harfi ishlatiladi.

### O‘rnatish

```sh
npm install
npm start
```

`npm install` build bosqichida Puppeteer uchun Chrome’ni avtomatik o‘rnatadi. Render’da Build Command `npm install`, Start Command esa `npm start` bo‘lsin. Agar build’da lifecycle scriptlar o‘chirilgan bo‘lsa, Build Command’ni `npm install && npx puppeteer browsers install chrome` qilib belgilang.

Serverda Chrome oldindan o‘rnatilgan bo‘lsa, uning yo‘lini `PUPPETEER_EXECUTABLE_PATH` muhit o‘zgaruvchisida ko‘rsating.

Linux serverda Chromium ishga tushishi uchun tizim kutubxonalari ham kerak bo‘ladi. Debian/Ubuntu’da:

```sh
sudo apt-get update
sudo apt-get install -y libasound2 libatk1.0-0 libatk-bridge2.0-0 libc6 libcairo2 libcups2 \
  libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libglib2.0-0 libgtk-3-0 libnspr4 \
  libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxdamage1 \
  libxext6 libxfixes3 libxrandr2 libxrender1 libxss1 libxtst6 xdg-utils
```

Testlar: `npm test`.
