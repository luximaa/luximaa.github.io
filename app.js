const MADRID_TIMEZONE = "Europe/Madrid";
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const LIVE_UPDATE_MS = 30 * 1000;
const REE_BASE_URL =
  "https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real";
const WEATHER_BASE_URL = "https://api.open-meteo.com/v1/forecast";

const WEATHER_LOCATIONS = {
  madrid: {
    label: "Madrid",
    latitude: 40.4168,
    longitude: -3.7038,
  },
  valencia: {
    label: "Valencia",
    latitude: 39.4699,
    longitude: -0.3763,
  },
  "los-angeles-de-san-rafael": {
    label: "Los Ángeles de San Rafael",
    latitude: 40.7764,
    longitude: -4.2225,
  },
};

const uiState = {
  currentView: "lux",
  currentCity: "madrid",
};

const electricityState = {
  entries: [],
  fetchedAt: null,
  isLoading: false,
  summary: null,
};

const weatherState = {
  cache: {},
  loadingKeys: new Set(),
};

const elements = {
  viewButtons: [...document.querySelectorAll("[data-view-trigger]")],
  viewPanels: [...document.querySelectorAll("[data-view-panel]")],
  cityButtons: [...document.querySelectorAll("[data-city-trigger]")],
  currentPrice: document.querySelector("#current-price"),
  currentLevel: document.querySelector("#current-level"),
  currentSlot: document.querySelector("#current-slot"),
  currentNext: document.querySelector("#current-next"),
  cheapestPrice: document.querySelector("#cheapest-price"),
  cheapestSlot: document.querySelector("#cheapest-slot"),
  averagePrice: document.querySelector("#average-price"),
  priciestPrice: document.querySelector("#priciest-price"),
  priciestSlot: document.querySelector("#priciest-slot"),
  dayTitle: document.querySelector("#day-title"),
  updatedAt: document.querySelector("#updated-at"),
  statusMessage: document.querySelector("#status-message"),
  priceList: document.querySelector("#price-list"),
  weatherCityTitle: document.querySelector("#weather-city-title"),
  weatherUpdatedAt: document.querySelector("#weather-updated-at"),
  weatherStatusMessage: document.querySelector("#weather-status-message"),
  weatherCurrentTemperature: document.querySelector("#weather-current-temperature"),
  weatherCondition: document.querySelector("#weather-condition"),
  weatherFeelsLike: document.querySelector("#weather-feels-like"),
  weatherRange: document.querySelector("#weather-range"),
  weatherMaxTemperature: document.querySelector("#weather-max-temperature"),
  weatherMinTemperature: document.querySelector("#weather-min-temperature"),
  weatherWindSpeed: document.querySelector("#weather-wind-speed"),
};

const titleFormatter = new Intl.DateTimeFormat("es-ES", {
  timeZone: MADRID_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});

const timeFormatter = new Intl.DateTimeFormat("es-ES", {
  timeZone: MADRID_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const numberFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

const temperatureFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const windFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

setupViewButtons();
setupCityButtons();

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    loadPrices({ quiet: true });

    if (
      uiState.currentView === "temperature" ||
      weatherState.cache[uiState.currentCity]
    ) {
      loadWeather({ cityKey: uiState.currentCity, quiet: true });
    }
  }
});

renderSkeleton();
renderWeatherPlaceholder(WEATHER_LOCATIONS[uiState.currentCity].label);
loadPrices();
loadWeather({ cityKey: uiState.currentCity, quiet: true });
setInterval(updateLiveView, LIVE_UPDATE_MS);
setInterval(() => loadPrices({ quiet: true }), REFRESH_INTERVAL_MS);
setInterval(() => {
  if (
    uiState.currentView === "temperature" ||
    weatherState.cache[uiState.currentCity]
  ) {
    loadWeather({ cityKey: uiState.currentCity, quiet: true });
  }
}, REFRESH_INTERVAL_MS);

async function loadPrices({ quiet = false } = {}) {
  if (electricityState.isLoading) {
    return;
  }

  electricityState.isLoading = true;

  if (!quiet) {
    renderSkeleton();
    setStatus("");
  }

  try {
    const response = await fetch(buildApiUrl(), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`La API respondió con ${response.status}`);
    }

    const payload = await response.json();
    const entries = normalizeEntries(payload);

    if (!entries.length) {
      throw new Error("La API no devolvió tramos válidos");
    }

    electricityState.entries = entries;
    electricityState.fetchedAt = new Date();

    renderSchedule();
    setStatus("");
  } catch (error) {
    console.error(error);

    if (electricityState.entries.length) {
      updateLiveView();
      setStatus(
        "No he podido refrescar ahora mismo. Sigo mostrando el último dato cargado.",
        "error",
      );
    } else {
      renderPriceError();
      setStatus(
        "No he podido cargar el precio de la luz. Prueba otra vez en un momento.",
        "error",
      );
    }
  } finally {
    electricityState.isLoading = false;
  }
}

async function loadWeather({ cityKey = uiState.currentCity, quiet = false } = {}) {
  if (!WEATHER_LOCATIONS[cityKey] || weatherState.loadingKeys.has(cityKey)) {
    return;
  }

  const location = WEATHER_LOCATIONS[cityKey];
  weatherState.loadingKeys.add(cityKey);

  if (!quiet && uiState.currentCity === cityKey) {
    renderWeatherPlaceholder(location.label);
    setWeatherStatus("");
  }

  try {
    const response = await fetch(buildWeatherApiUrl(location), {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`La API del tiempo respondió con ${response.status}`);
    }

    const payload = await response.json();
    const normalized = normalizeWeather(payload);

    if (!normalized) {
      throw new Error("La API del tiempo no devolvió datos válidos");
    }

    weatherState.cache[cityKey] = {
      ...normalized,
      fetchedAt: new Date(),
      locationLabel: location.label,
    };

    if (uiState.currentCity === cityKey) {
      renderWeather(cityKey);
      setWeatherStatus("");
    }
  } catch (error) {
    console.error(error);

    if (weatherState.cache[cityKey] && uiState.currentCity === cityKey) {
      renderWeather(cityKey);
      setWeatherStatus(
        "No he podido refrescar ahora mismo. Sigo mostrando el último dato cargado.",
        "error",
      );
    } else if (uiState.currentCity === cityKey) {
      renderWeatherError(location.label);
      setWeatherStatus(
        "No he podido cargar la temperatura ahora mismo. Prueba otra vez en un momento.",
        "error",
      );
    }
  } finally {
    weatherState.loadingKeys.delete(cityKey);
  }
}

function setupViewButtons() {
  elements.viewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const nextView = button.dataset.viewTrigger;
      if (!nextView || nextView === uiState.currentView) {
        return;
      }

      setView(nextView);
    });
  });
}

function setupCityButtons() {
  elements.cityButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const cityKey = button.dataset.cityTrigger;
      if (!cityKey || cityKey === uiState.currentCity) {
        return;
      }

      uiState.currentCity = cityKey;
      updateCityButtons();

      if (weatherState.cache[cityKey]) {
        renderWeather(cityKey);
        setWeatherStatus("");
      } else {
        loadWeather({ cityKey });
      }
    });
  });
}

function setView(view) {
  uiState.currentView = view;

  elements.viewButtons.forEach((button) => {
    const isActive = button.dataset.viewTrigger === view;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });

  elements.viewPanels.forEach((panel) => {
    const isActive = panel.dataset.viewPanel === view;
    panel.classList.toggle("is-active", isActive);
    panel.hidden = !isActive;
  });

  if (view === "temperature") {
    if (weatherState.cache[uiState.currentCity]) {
      renderWeather(uiState.currentCity);
      setWeatherStatus("");
    } else {
      loadWeather({ cityKey: uiState.currentCity });
    }
  }
}

function updateCityButtons() {
  elements.cityButtons.forEach((button) => {
    const isActive = button.dataset.cityTrigger === uiState.currentCity;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function normalizeEntries(payload) {
  const pvpcSeries = payload?.included?.find((item) => item.type === "PVPC");
  const values = pvpcSeries?.attributes?.values;

  if (!Array.isArray(values)) {
    return [];
  }

  return values
    .map((item) => {
      const date = new Date(item.datetime);
      const madridHour = Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: MADRID_TIMEZONE,
          hour: "2-digit",
          hourCycle: "h23",
        }).format(date),
      );
      const pricePerMWh = Number(item.value);

      if (!Number.isFinite(pricePerMWh) || !Number.isFinite(madridHour)) {
        return null;
      }

      return {
        slotKey: String(madridHour),
        startHour: madridHour,
        endHour: (madridHour + 1) % 24,
        price: pricePerMWh / 1000,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.startHour - right.startHour);
}

function normalizeWeather(payload) {
  const current = payload?.current;
  const daily = payload?.daily;

  if (
    !current ||
    !daily ||
    !Array.isArray(daily.temperature_2m_max) ||
    !Array.isArray(daily.temperature_2m_min)
  ) {
    return null;
  }

  const temperature = Number(current.temperature_2m);
  const apparentTemperature = Number(current.apparent_temperature);
  const weatherCode = Number(current.weather_code);
  const windSpeed = Number(current.wind_speed_10m);
  const maxTemperature = Number(daily.temperature_2m_max[0]);
  const minTemperature = Number(daily.temperature_2m_min[0]);

  if (
    !Number.isFinite(temperature) ||
    !Number.isFinite(apparentTemperature) ||
    !Number.isFinite(weatherCode) ||
    !Number.isFinite(windSpeed) ||
    !Number.isFinite(maxTemperature) ||
    !Number.isFinite(minTemperature)
  ) {
    return null;
  }

  return {
    temperature,
    apparentTemperature,
    weatherCode,
    windSpeed,
    maxTemperature,
    minTemperature,
  };
}

function renderSchedule() {
  if (!electricityState.entries.length) {
    return;
  }

  const summary = getSummary(electricityState.entries);
  const { entries, currentEntry, cheapestEntry, priciestEntry, averagePrice } =
    summary;
  electricityState.summary = summary;

  elements.dayTitle.textContent = capitalize(titleFormatter.format(new Date()));
  elements.updatedAt.textContent = electricityState.fetchedAt
    ? `Actualizado a las ${timeFormatter.format(electricityState.fetchedAt)}`
    : "Sin actualizar";
  elements.currentPrice.textContent = `${formatPrice(currentEntry.price)} €/kWh`;

  const currentLevel = getLevel(currentEntry);
  elements.currentLevel.textContent = currentLevel.label;
  elements.currentLevel.dataset.level = currentLevel.tone;

  const minutesRemaining = getMinutesRemaining(summary.nowParts);
  elements.currentSlot.textContent =
    `${formatSlot(currentEntry)} · cambia en ${minutesRemaining} min`;

  elements.currentNext.textContent = summary.nextEntry
    ? `Siguiente tramo: ${formatPrice(summary.nextEntry.price)} €/kWh ` +
      `a las ${padHour(summary.nextEntry.startHour)}:00`
    : "Último tramo del día. El siguiente precio llegará con la tarifa de mañana.";

  elements.cheapestPrice.textContent = `${formatPrice(cheapestEntry.price)} €/kWh`;
  elements.cheapestSlot.textContent = formatSlot(cheapestEntry);
  elements.averagePrice.textContent = formatPrice(averagePrice);
  elements.priciestPrice.textContent = `${formatPrice(priciestEntry.price)} €/kWh`;
  elements.priciestSlot.textContent = formatSlot(priciestEntry);

  renderList(entries, currentEntry, cheapestEntry, priciestEntry);
}

function renderWeather(cityKey = uiState.currentCity) {
  const weather = weatherState.cache[cityKey];
  const location = WEATHER_LOCATIONS[cityKey];

  if (!weather || !location) {
    renderWeatherPlaceholder(
      location ? location.label : WEATHER_LOCATIONS[uiState.currentCity].label,
    );
    return;
  }

  elements.weatherCityTitle.textContent = weather.locationLabel;
  elements.weatherUpdatedAt.textContent = weather.fetchedAt
    ? `Actualizado a las ${timeFormatter.format(weather.fetchedAt)}`
    : "Sin actualizar";
  elements.weatherCurrentTemperature.textContent =
    formatTemperature(weather.temperature);
  elements.weatherCondition.textContent = getWeatherLabel(weather.weatherCode);
  elements.weatherFeelsLike.textContent =
    `Sensación térmica: ${formatTemperature(weather.apparentTemperature)}`;
  elements.weatherRange.textContent =
    `Hoy entre ${formatTemperature(weather.minTemperature)} y ${formatTemperature(weather.maxTemperature)}`;
  elements.weatherMaxTemperature.textContent =
    formatTemperature(weather.maxTemperature);
  elements.weatherMinTemperature.textContent =
    formatTemperature(weather.minTemperature);
  elements.weatherWindSpeed.textContent = formatWind(weather.windSpeed);
}

function getSummary(entries) {
  const nowParts = getMadridParts();
  const currentEntry =
    entries.find((entry) => entry.startHour === nowParts.hour) ?? entries[0];
  const currentIndex = entries.findIndex(
    (entry) => entry.slotKey === currentEntry.slotKey,
  );
  const nextEntry =
    currentIndex >= 0 && currentIndex < entries.length - 1
      ? entries[currentIndex + 1]
      : null;
  const cheapestEntry = entries.reduce((lowest, entry) =>
    entry.price < lowest.price ? entry : lowest,
  );
  const priciestEntry = entries.reduce((highest, entry) =>
    entry.price > highest.price ? entry : highest,
  );
  const averagePrice =
    entries.reduce((sum, entry) => sum + entry.price, 0) / entries.length;
  const lowThreshold = averagePrice * 0.85;
  const highThreshold = averagePrice * 1.15;

  return {
    nowParts,
    entries,
    currentEntry,
    nextEntry,
    cheapestEntry,
    priciestEntry,
    averagePrice,
    lowThreshold,
    highThreshold,
  };
}

function renderList(entries, currentEntry, cheapestEntry, priciestEntry) {
  elements.priceList.innerHTML = "";

  const prices = entries.map((entry) => entry.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const spread = Math.max(maxPrice - minPrice, 0.0001);

  entries.forEach((entry) => {
    const row = document.createElement("li");
    const level = getLevel(entry);
    const width = ((entry.price - minPrice) / spread) * 100;
    const isCurrent = entry.slotKey === currentEntry.slotKey;
    const tagLabel = isCurrent
      ? "Ahora"
      : entry.slotKey === cheapestEntry.slotKey
        ? "Mínima"
        : entry.slotKey === priciestEntry.slotKey
          ? "Máxima"
          : "";

    row.className = `price-row${isCurrent ? " is-current" : ""}`;
    row.dataset.level = level.tone;

    const copy = document.createElement("div");
    copy.className = "row-copy";

    const top = document.createElement("div");
    top.className = "row-top";

    const slot = document.createElement("span");
    slot.className = "slot-label";
    slot.textContent = formatSlot(entry);

    top.append(slot);

    if (tagLabel) {
      const tag = document.createElement("span");
      tag.className = "row-tag";
      tag.textContent = tagLabel;
      top.append(tag);
    }

    const bar = document.createElement("div");
    bar.className = "row-bar";

    const barFill = document.createElement("span");
    barFill.style.width = `${Math.max(width, 8)}%`;
    bar.append(barFill);

    copy.append(top, bar);

    const price = document.createElement("strong");
    price.className = `row-price is-${level.tone}`;
    price.textContent = `${formatPrice(entry.price)} €/kWh`;

    row.append(copy, price);
    elements.priceList.append(row);
  });
}

function updateLiveView() {
  if (!electricityState.entries.length) {
    return;
  }

  renderSchedule();
}

function renderSkeleton() {
  elements.priceList.innerHTML = "";

  for (let index = 0; index < 6; index += 1) {
    const row = document.createElement("li");
    row.className = "price-row skeleton";

    const copy = document.createElement("div");
    copy.className = "row-copy";

    const top = document.createElement("div");
    top.className = "row-top";

    const lineA = document.createElement("div");
    lineA.className = "skeleton-line";
    lineA.style.width = "7.5rem";
    lineA.style.height = "1rem";

    const lineB = document.createElement("div");
    lineB.className = "skeleton-line short";
    lineB.style.height = "0.85rem";

    const lineC = document.createElement("div");
    lineC.className = "skeleton-line";
    lineC.style.width = "100%";
    lineC.style.height = "0.35rem";
    lineC.style.marginTop = "0.65rem";

    top.append(lineA, lineB);
    copy.append(top, lineC);

    const price = document.createElement("div");
    price.className = "skeleton-line";
    price.style.width = "6.75rem";
    price.style.height = "1rem";
    price.style.alignSelf = "center";

    row.append(copy, price);
    elements.priceList.append(row);
  }
}

function renderPriceError() {
  electricityState.summary = null;
  elements.currentPrice.textContent = "--";
  elements.currentLevel.textContent = "Sin datos";
  elements.currentLevel.dataset.level = "";
  elements.currentSlot.textContent = "No he podido encontrar el tramo actual.";
  elements.currentNext.textContent = "";
  elements.cheapestPrice.textContent = "--";
  elements.cheapestSlot.textContent = "--";
  elements.averagePrice.textContent = "--";
  elements.priciestPrice.textContent = "--";
  elements.priciestSlot.textContent = "--";
  elements.dayTitle.textContent = "Sin precios disponibles";
  elements.updatedAt.textContent = "Sin actualizar";
  elements.priceList.innerHTML = "";
}

function renderWeatherPlaceholder(locationLabel) {
  elements.weatherCityTitle.textContent = locationLabel;
  elements.weatherUpdatedAt.textContent = "Sin actualizar";
  elements.weatherCurrentTemperature.textContent = "--";
  elements.weatherCondition.textContent = "Cargando";
  elements.weatherFeelsLike.textContent = "Consultando la temperatura...";
  elements.weatherRange.textContent = "";
  elements.weatherMaxTemperature.textContent = "--";
  elements.weatherMinTemperature.textContent = "--";
  elements.weatherWindSpeed.textContent = "--";
}

function renderWeatherError(locationLabel) {
  elements.weatherCityTitle.textContent = locationLabel;
  elements.weatherUpdatedAt.textContent = "Sin actualizar";
  elements.weatherCurrentTemperature.textContent = "--";
  elements.weatherCondition.textContent = "Sin datos";
  elements.weatherFeelsLike.textContent =
    "No he podido encontrar la temperatura actual.";
  elements.weatherRange.textContent = "";
  elements.weatherMaxTemperature.textContent = "--";
  elements.weatherMinTemperature.textContent = "--";
  elements.weatherWindSpeed.textContent = "--";
}

function setStatus(message, tone = "") {
  elements.statusMessage.textContent = message;
  elements.statusMessage.className = "status-message";

  if (tone) {
    elements.statusMessage.classList.add(`is-${tone}`);
  }
}

function setWeatherStatus(message, tone = "") {
  elements.weatherStatusMessage.textContent = message;
  elements.weatherStatusMessage.className = "status-message";

  if (tone) {
    elements.weatherStatusMessage.classList.add(`is-${tone}`);
  }
}

function getMadridParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: MADRID_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

function getMinutesRemaining(nowParts) {
  const elapsedSeconds = nowParts.minute * 60 + nowParts.second;
  return Math.max(1, Math.ceil((3600 - elapsedSeconds) / 60));
}

function getLevel(entry) {
  if (!electricityState.summary) {
    return { tone: "mid", label: "Media" };
  }

  if (entry.price <= electricityState.summary.lowThreshold) {
    return { tone: "cheap", label: "Barata" };
  }

  if (entry.price < electricityState.summary.highThreshold) {
    return { tone: "mid", label: "Media" };
  }

  return { tone: "high", label: "Alta" };
}

function getWeatherLabel(code) {
  if (code === 0) {
    return "Despejado";
  }

  if ([1, 2].includes(code)) {
    return "Poco nuboso";
  }

  if (code === 3) {
    return "Cubierto";
  }

  if ([45, 48].includes(code)) {
    return "Niebla";
  }

  if ([51, 53, 55, 56, 57].includes(code)) {
    return "Llovizna";
  }

  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return "Lluvia";
  }

  if ([71, 73, 75, 77, 85, 86].includes(code)) {
    return "Nieve";
  }

  if ([95, 96, 99].includes(code)) {
    return "Tormenta";
  }

  return "Variable";
}

function buildApiUrl() {
  const today = getMadridDateString();
  const params = new URLSearchParams({
    start_date: `${today}T00:00`,
    end_date: `${today}T23:59`,
    time_trunc: "hour",
    geo_trunc: "electric_system",
    geo_limit: "peninsular",
    geo_ids: "8741",
  });

  return `${REE_BASE_URL}?${params.toString()}`;
}

function buildWeatherApiUrl(location) {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
    daily: "temperature_2m_max,temperature_2m_min",
    forecast_days: "1",
    timezone: MADRID_TIMEZONE,
    wind_speed_unit: "kmh",
  });

  return `${WEATHER_BASE_URL}?${params.toString()}`;
}

function getMadridDateString(date = new Date()) {
  const parts = getMadridParts(date);
  const year = String(parts.year);
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatSlot(entry) {
  return `${padHour(entry.startHour)}:00 - ${padHour(entry.endHour)}:00`;
}

function formatPrice(price) {
  return numberFormatter.format(price);
}

function formatTemperature(value) {
  return `${temperatureFormatter.format(value)} °C`;
}

function formatWind(value) {
  return windFormatter.format(value);
}

function padHour(hour) {
  return String(hour).padStart(2, "0");
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
