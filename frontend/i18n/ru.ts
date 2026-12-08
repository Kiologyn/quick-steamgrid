import type { Key } from './en';

export const ru: Record<Key, string> = {
	'menu.artwork': 'Оформление…',

	'asset.capsule': 'Обложка',
	'asset.header': 'Широкая обложка',
	'asset.hero': 'Фон',
	'asset.logo': 'Логотип',

	'window.title': 'Оформление — {name}',
	'window.game': 'Игра в SteamGridDB',
	'window.changeGame': 'Сменить',
	'window.searchGame': 'Название игры',
	'window.search': 'Найти',
	'window.noGames': 'Ничего не найдено',
	'window.cancel': 'Отмена',
	'window.verified': 'проверена',

	'filter.style': 'Стиль',
	'filter.size': 'Размер',
	'filter.any': 'Любой',
	'filter.nsfw': '18+',
	'filter.humor': 'Юмор',

	'style.alternate': 'Альтернативный',
	'style.blurred': 'Размытый',
	'style.white_logo': 'Белый логотип',
	'style.material': 'Material',
	'style.no_logo': 'Без логотипа',
	'style.official': 'Официальный',
	'style.white': 'Белый',
	'style.black': 'Чёрный',
	'style.custom': 'Свой',

	'grid.current': 'Сейчас',
	'grid.default': 'Стандартная Steam',
	'grid.count': '{shown} из {total}',
	'grid.more': 'Показать ещё',
	'grid.loading': 'Загрузка…',
	'grid.empty': 'Под эти фильтры картинок нет.',
	'grid.resetFilters': 'Сбросить фильтры',

	'footer.nothing': 'Выберите картинку',
	'footer.selected': '{width}×{height} · {style} · автор {author}',
	'footer.apply': 'Применить',
	'footer.applying': 'Применяю…',
	'footer.reset': 'Вернуть стандартную',

	'status.applied': '{asset}: применено',
	'status.reset': '{asset}: возвращена стандартная',
	'status.failed': 'Не удалось применить: {error}',

	'tabs.prev': 'Предыдущая вкладка',
	'tabs.next': 'Следующая вкладка',

	'error.no_key': 'Нужен API-ключ SteamGridDB.',
	'error.unauthorized': 'SteamGridDB не принял API-ключ.',
	'error.not_found': 'В SteamGridDB нет такой игры.',
	'error.rate_limited': 'Слишком много запросов к SteamGridDB. Подождите минуту и повторите.',
	'error.network': 'Нет связи с SteamGridDB.',
	'error.server': 'У SteamGridDB неполадки. Попробуйте позже.',
	'error.not_image': 'Файл не картинка.',
	'error.unknown': 'Что-то пошло не так ({code}).',
	'error.retry': 'Повторить',

	'key.title': 'API-ключ SteamGridDB',
	'key.description': 'Бесплатно: войдите на SteamGridDB, откройте Preferences → API и создайте ключ.',
	'key.get': 'Получить ключ',
	'key.check': 'Проверить',
	'key.save': 'Сохранить',
	'key.checking': 'Проверяю…',
	'key.ok': 'Ключ работает.',
	'key.saved': 'Сохранено.',

	'settings.language': 'Язык',
	'settings.language.auto': 'Как в Steam',
	'settings.searchDefaults': 'Поиск',
	'settings.nsfw': 'Показывать картинки 18+',
	'settings.humor': 'Показывать юмористические картинки',
	'settings.about': 'Окно оформления открывается из меню игры: «{item}».',

	'game.notFound': 'В SteamGridDB эта игра не найдена по ID из Steam. Выберите её по названию.',
};
