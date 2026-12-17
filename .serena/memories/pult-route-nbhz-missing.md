# 17.12.2026 - в React-пульті нет поля «Маршрут НБХЗ»

- Excel закупщицы по НБХЗ (лист «Вивантаження ДД.ММ.РРРР») берёт маршрут из `stores.route_nbhz` (`server/src/reports/nbhz.js:76`, `directions.js`: nbhz.routeAlias = routeNbhz). Хлеб Рома / ВК / овощи берут `stores.route`.
- В `server/admin-ui/src/components/StoresView.jsx` есть только поле «Маршрут» (`route`); `routeNbhz` - лишь пустое значение по умолчанию формы добавления (стр. 46). Старая `scripts/admin-card.html` поле имела. Потеряно при переходе на React-пульт (8a2941e).
- Симптом: точка Наталии Ужвій 94 - route='Салтовка 7', route_nbhz='' → в Excel НБХЗ маршрут пустой (1 из 27 точек).
- Данные не менялись, фикс не сделан; деплой только по команде «пуш».
- Дедлайн Рома 17.12 до 16:30 проверен: settings.deadline_override активен (from=to=17.12, поставлен 15:00 Киева), база 16:00; продавцы получают 16:30 из /api bootstrap, закупщица - из buyer info.
