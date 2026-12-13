# Bilasanmi-Bot

## Natijalar kartasi

`📊 Natijalarim` kartasi mavjud Sharp kutubxonasi orqali 1122×1402 PNG sifatida yaratiladi. Fon rasmi `assets/natijalarim_bg.png` ichida. Telegram profil rasmi bo‘lmasa, ismning bosh harfi ko‘rsatiladi. Chrome yoki alohida shrift o‘rnatish talab qilinmaydi.

### Ishga tushirish

```sh
npm install
npm start
```

`ADMIN_IDS` qiymatiga adminlarning Telegram raqamli IDlarini vergul bilan ajratib yozing. Yangi foydalanuvchi birinchi marta ro‘yxatdan o‘tganda adminlarga uning ismi va jami obunachilar soni yuboriladi. Bir necha yangi obunachi qisqa vaqt ichida kelsa, xabarlar 5 soniyalik guruhlarga jamlanadi.

Bot profili nomi va qisqa tavsifi o‘zbek, rus, ingliz, turk, arab, qirg‘iz, qozoq va fors tillarida avtomatik sozlanadi. Telegram foydalanuvchining interfeys tiliga mos matnni ko‘rsatadi; boshqa tillar uchun o‘zbekcha standart matn ishlatiladi.

## Spin barabani

Admin `/admin` menyusidagi **Spin sovrinlari** bo‘limidan ko‘pi bilan 12 ta sovrin qo‘shishi mumkin. **Sovrin qo‘shish** tugmasi bosilgach, bot sovrin nomini, tushish ehtimolini foizda (1–200%) va dona sonini (1–100000) navbatma-navbat so‘raydi. Barcha sovrinlar uchun foizlar yig‘indisi 200% dan oshmasligi kerak. Biror sovrin tugasa, qolgan sovrinlar foiz nisbati asosida barabanda chiqadi.

Har bir Telegram foydalanuvchisi bir marta spin qiladi. Sovrinni talab qilish uchun foydalanuvchi majburiy kanallarga obuna bo‘lishi va uning taklif havolasi orqali botga ilk bor kirgan 5 ta do‘sti bepul spin qilgan bo‘lishi kerak. Sovrin olish so‘rovi adminga yuboriladi.

Spin sovrinlari va foydalanuvchining bir martalik spin natijasi MongoDB tranzaksiyasi orqali saqlanadi. Shu sabab MongoDB replica set yoki sharded cluster kerak (MongoDB Atlas qo‘llab-quvvatlanadi). `ADMIN_IDS` orqali sovrin so‘rovlarini qabul qiladigan adminlarning Telegram IDlarini sozlang.

Testlar: `npm test`.
