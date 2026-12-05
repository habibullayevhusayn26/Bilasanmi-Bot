export const BOT_NAMES = Object.freeze({
  default: '🤔 Bilasanmi?',
  ru: '🤔 Ты меня знаешь?',
  en: '🤔 Do You Know Me?',
  tr: '🤔 Beni Tanıyor musun?',
  ar: '🤔 هل تعرفني؟',
  ky: '🤔 Мени билесиңби?',
  kk: '🤔 Мені білесің бе?',
  fa: '🤔 من را می‌شناسی؟'
});

export const BOT_SHORT_DESCRIPTIONS = Object.freeze({
  default: '👥 Do‘stlaring seni qanchalik taniydi? 📝 Test tuz, 🔗 havolani ulash va 📊 natijalarni ko‘r!',
  ru: '👥 Насколько хорошо тебя знают друзья? 📝 Создай тест, 🔗 поделись ссылкой и 📊 смотри результаты!',
  en: '👥 How well do your friends know you? 📝 Create a quiz, 🔗 share the link, and 📊 see the results!',
  tr: '👥 Arkadaşların seni ne kadar iyi tanıyor? 📝 Test oluştur, 🔗 bağlantıyı paylaş ve 📊 sonuçları gör!',
  ar: '👥 إلى أي مدى يعرفك أصدقاؤك؟ 📝 أنشئ اختبارًا، 🔗 شارك الرابط، و📊 شاهد النتائج!',
  ky: '👥 Досторуң сени канчалык жакшы билишет? 📝 Тест түз, 🔗 шилтемени бөлүшүп, 📊 жыйынтыктарды көр!',
  kk: '👥 Достарың сені қаншалықты жақсы біледі? 📝 Тест құрастыр, 🔗 сілтемені бөлісіп, 📊 нәтижелерді көр!',
  fa: '👥 دوستانت چقدر تو را می‌شناسند؟ 📝 آزمون بساز، 🔗 پیوند را به اشتراک بگذار و 📊 نتایج را ببین!'
});

export async function setLocalizedBotNames(telegramApi, logger = console) {
  await Promise.all(Object.entries(BOT_NAMES).map(async ([languageCode, name]) => {
    try {
      await telegramApi('setMyName', {
        name,
        ...(languageCode === 'default' ? {} : { language_code: languageCode })
      });
    } catch (error) {
      const language = languageCode === 'default' ? 'default' : languageCode;
      logger.error(`Could not set the bot name for ${language}:`, error.message);
    }
  }));
}

export async function setLocalizedBotShortDescriptions(telegramApi, logger = console) {
  await Promise.all(Object.entries(BOT_SHORT_DESCRIPTIONS).map(async ([languageCode, shortDescription]) => {
    try {
      await telegramApi('setMyShortDescription', {
        short_description: shortDescription,
        ...(languageCode === 'default' ? {} : { language_code: languageCode })
      });
    } catch (error) {
      const language = languageCode === 'default' ? 'default' : languageCode;
      logger.error(`Could not set the bot short description for ${language}:`, error.message);
    }
  }));
}
