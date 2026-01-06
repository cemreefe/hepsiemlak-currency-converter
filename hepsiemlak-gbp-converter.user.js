// ==UserScript==
// @name         Hepsiemlak TRY Currency Converter
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  Convert TRY property prices to GBP/USD/EUR on Hepsiemlak
// @author       You
// @match        https://www.hepsiemlak.com/*
// @match        https://hepsiemlak.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=hepsiemlak.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      api.exchangerate-api.com
// @connect      open.er-api.com
// @connect      api.frankfurter.app
// @connect      *
// ==/UserScript==

(function() {
    'use strict';

    const CURRENCIES = {
        TRY: { symbol: '₺', flag: '🇹🇷', locale: 'tr-TR' },
        GBP: { symbol: '£', flag: '🇬🇧', locale: 'en-GB' },
        USD: { symbol: '$', flag: '🇺🇸', locale: 'en-US' },
        EUR: { symbol: '€', flag: '🇪🇺', locale: 'de-DE' }
    };

    const EXCHANGE_APIS = [
        {
            name: 'ExchangeRate-API',
            url: 'https://api.exchangerate-api.com/v4/latest/TRY',
            extractRates: (data) => ({
                GBP: data.rates?.GBP,
                USD: data.rates?.USD,
                EUR: data.rates?.EUR
            })
        },
        {
            name: 'Open ExchangeRate',
            url: 'https://open.er-api.com/v6/latest/TRY',
            extractRates: (data) => ({
                GBP: data.rates?.GBP,
                USD: data.rates?.USD,
                EUR: data.rates?.EUR
            })
        }
    ];

    let exchangeRates = null;
    let rateFetched = false;
    let rateFetchPromise = null;
    let selectedCurrency = GM_getValue('selectedCurrency', 'GBP');

    function parseTurkishNumber(priceStr) {
        const cleaned = priceStr.replace(/[^\d.,]/g, '');
        const normalized = cleaned.replace(/\./g, '').replace(',', '.');
        return parseFloat(normalized);
    }

    function formatPrice(amount, currency) {
        const config = CURRENCIES[currency];
        return new Intl.NumberFormat(config.locale, {
            style: 'currency',
            currency: currency,
            minimumFractionDigits: 0,
            maximumFractionDigits: 0
        }).format(amount);
    }

    function formatCompactPrice(amount, currency) {
        const config = CURRENCIES[currency];
        if (amount >= 1000000) {
            return config.symbol + (amount / 1000000).toFixed(1) + 'M';
        } else if (amount >= 1000) {
            return config.symbol + (amount / 1000).toFixed(0) + 'K';
        }
        return config.symbol + amount.toFixed(0);
    }

    function fetchFromApi(api) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: api.url,
                timeout: 15000,
                headers: {
                    'Accept': 'application/json'
                },
                onload: (response) => {
                    if (response.status >= 200 && response.status < 300) {
                        try {
                            const data = JSON.parse(response.responseText);
                            const rates = api.extractRates(data);
                            if (rates.GBP && rates.USD && rates.EUR) {
                                resolve(rates);
                            } else {
                                reject(new Error('Could not extract all rates from response'));
                            }
                        } catch (e) {
                            reject(new Error(`JSON parse error: ${e.message}`));
                        }
                    } else {
                        reject(new Error(`HTTP ${response.status}: ${response.statusText}`));
                    }
                },
                onerror: (err) => reject(new Error(`Network error: ${err.error || 'unknown'}`)),
                ontimeout: () => reject(new Error('Request timeout (15s)'))
            });
        });
    }

    async function fetchExchangeRates() {
        if (rateFetched) return exchangeRates;
        if (rateFetchPromise) return rateFetchPromise;

        rateFetchPromise = (async () => {
            for (let i = 0; i < EXCHANGE_APIS.length; i++) {
                const api = EXCHANGE_APIS[i];
                try {
                    console.log(`[HepsiemlakFX] Trying ${api.name}...`);
                    const rates = await fetchFromApi(api);
                    exchangeRates = rates;
                    rateFetched = true;
                    console.log(`[HepsiemlakFX] ✓ ${api.name}:`, rates);
                    return rates;
                } catch (e) {
                    console.warn(`[HepsiemlakFX] ✗ ${api.name} failed:`, e.message);
                }
            }
            console.error('[HepsiemlakFX] All APIs failed to fetch exchange rates');
            return null;
        })();

        return rateFetchPromise;
    }

    // === LIST VIEW HANDLING ===

    function convertPriceElement(priceElement) {
        if (!exchangeRates) return;

        const priceText = priceElement.childNodes[0]?.textContent?.trim();
        if (!priceText) return;

        const tryAmount = parseTurkishNumber(priceText);
        if (isNaN(tryAmount)) return;

        let convertedSpan = priceElement.parentElement.querySelector('.converted-price');
        
        if (!convertedSpan) {
            convertedSpan = document.createElement('span');
            convertedSpan.className = 'converted-price';
            convertedSpan.style.cssText = `
                display: block;
                color: #2e7d32;
                font-size: 1.15em;
                font-weight: 600;
                margin-top: 4px;
                padding-left: 8px;
            `;
            priceElement.parentElement.appendChild(convertedSpan);
        }

        convertedSpan.dataset.tryAmount = tryAmount;
        const rate = exchangeRates[selectedCurrency];
        const convertedAmount = tryAmount * rate;
        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
    }

    function processListingElement(listingItem) {
        const priceElement = listingItem.querySelector('.list-view-price');
        if (priceElement) {
            convertPriceElement(priceElement);
        }
    }

    function processAllListings() {
        const listings = document.querySelectorAll('.listing-item');
        listings.forEach(processListingElement);
    }

    // === MAP VIEW HANDLING ===

    function convertMapMarker(markerElement) {
        if (!exchangeRates) return;

        const priceMarker = markerElement.querySelector('.price-marker') || markerElement;
        if (!priceMarker.dataset.price) return;

        const tryAmount = parseFloat(priceMarker.dataset.price);
        if (isNaN(tryAmount)) return;

        const priceSpan = markerElement.querySelector('.price-marker__price');
        if (!priceSpan) return;

        priceMarker.dataset.tryAmount = tryAmount;
        priceMarker.dataset.fxProcessed = 'true';

        const rate = exchangeRates[selectedCurrency];
        const convertedAmount = tryAmount * rate;

        const firstTextNode = priceSpan.childNodes[0];
        if (firstTextNode && firstTextNode.nodeType === Node.TEXT_NODE) {
            firstTextNode.textContent = '\n      ' + formatCompactPrice(convertedAmount, selectedCurrency) + '\n      ';
        }

        const tlSpan = priceSpan.querySelector('span');
        if (tlSpan) {
            tlSpan.style.display = 'none';
        }
    }

    function processAllMapMarkers() {
        const markers = document.querySelectorAll('.js-price-marker');
        markers.forEach(convertMapMarker);
    }

    // === MAP REALTY CARD (popup) HANDLING ===

    function convertMapRealtyCard(cardElement) {
        if (!exchangeRates) return;

        const priceDiv = cardElement.querySelector('.map-realty-card__price');
        if (!priceDiv) return;

        const strongEl = priceDiv.querySelector('strong');
        if (!strongEl) return;

        const priceText = strongEl.textContent.trim();
        const tryAmount = parseTurkishNumber(priceText);
        if (isNaN(tryAmount)) return;

        priceDiv.dataset.tryAmount = tryAmount;
        priceDiv.dataset.originalPrice = priceText;

        if (selectedCurrency === 'TRY') {
            return;
        }

        const rate = getRate(selectedCurrency);
        const convertedAmount = tryAmount * rate;

        let convertedSpan = priceDiv.querySelector('.converted-price-card');
        if (!convertedSpan) {
            convertedSpan = document.createElement('div');
            convertedSpan.className = 'converted-price-card';
            convertedSpan.style.cssText = `
                color: #2e7d32;
                font-size: 1.1em;
                font-weight: 600;
                margin-top: 4px;
            `;
            priceDiv.appendChild(convertedSpan);
        }

        convertedSpan.dataset.tryAmount = tryAmount;
        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
    }

    function processAllMapRealtyCards() {
        const cards = document.querySelectorAll('.map-realty-card__inner');
        cards.forEach(convertMapRealtyCard);
    }

    // === DETAIL PAGE HANDLING ===

    function convertDetailPagePrice() {
        if (!exchangeRates) return;

        const priceWrap = document.querySelector('.detail-price-wrap');
        if (!priceWrap) return;

        const priceEl = priceWrap.querySelector('p.price, p.fz24-text');
        if (!priceEl) return;

        const priceText = priceEl.textContent.trim().replace(/\s*TL\s*$/, '');
        const tryAmount = parseTurkishNumber(priceText);
        if (isNaN(tryAmount)) return;

        priceWrap.dataset.tryAmount = tryAmount;

        if (selectedCurrency === 'TRY') {
            const existingSpan = priceWrap.querySelector('.converted-price-detail');
            if (existingSpan) existingSpan.style.display = 'none';
            return;
        }

        const rate = getRate(selectedCurrency);
        const convertedAmount = tryAmount * rate;

        let convertedSpan = priceWrap.querySelector('.converted-price-detail');
        if (!convertedSpan) {
            convertedSpan = document.createElement('p');
            convertedSpan.className = 'converted-price-detail fz24-text';
            convertedSpan.style.cssText = `
                display: block;
                color: #2e7d32;
                font-size: 24px;
                font-weight: 600;
                margin-top: 8px;
                padding-left: 8px;
            `;
            priceWrap.appendChild(convertedSpan);
        }

        convertedSpan.style.display = 'block';
        convertedSpan.dataset.tryAmount = tryAmount;
        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
    }

    // === BIG PHOTO VIEW HANDLING ===

    function convertBigPhotoPrice() {
        if (!exchangeRates) return;

        const priceDiv = document.querySelector('.big-photo-owner .price');
        if (!priceDiv || priceDiv.dataset.fxProcessed) return;

        const priceSpan = priceDiv.querySelector('span:first-child');
        if (!priceSpan) return;

        const priceText = priceSpan.textContent.trim();
        const tryAmount = parseTurkishNumber(priceText);
        if (isNaN(tryAmount)) return;

        priceDiv.dataset.fxProcessed = 'true';
        priceDiv.dataset.tryAmount = tryAmount;

        if (selectedCurrency === 'TRY') {
            return;
        }

        const rate = getRate(selectedCurrency);
        const convertedAmount = tryAmount * rate;

        let convertedSpan = priceDiv.querySelector('.converted-price-bigphoto');
        if (!convertedSpan) {
            convertedSpan = document.createElement('div');
            convertedSpan.className = 'converted-price-bigphoto';
            convertedSpan.style.cssText = `
                display: block;
                color: #2e7d32;
                font-size: 1em;
                font-weight: 600;
                margin-top: 4px;
            `;
            priceDiv.appendChild(convertedSpan);
        }

        convertedSpan.style.display = 'block';
        convertedSpan.dataset.tryAmount = tryAmount;
        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
    }

    // === UPDATE ALL PRICES ===

    function getRate(currency) {
        if (currency === 'TRY') return 1;
        return exchangeRates[currency];
    }

    function updateAllConvertedPrices() {
        const isTRY = selectedCurrency === 'TRY';

        // Update list view prices
        const convertedSpans = document.querySelectorAll('.converted-price');
        convertedSpans.forEach(span => {
            if (isTRY) {
                span.style.display = 'none';
            } else {
                span.style.display = 'block';
                const tryAmount = parseFloat(span.dataset.tryAmount);
                if (!isNaN(tryAmount) && exchangeRates) {
                    const rate = getRate(selectedCurrency);
                    const convertedAmount = tryAmount * rate;
                    span.textContent = formatPrice(convertedAmount, selectedCurrency);
                }
            }
        });

        // Update map marker prices
        const markers = document.querySelectorAll('.price-marker[data-try-amount]');
        markers.forEach(marker => {
            const tryAmount = parseFloat(marker.dataset.tryAmount);
            const priceSpan = marker.querySelector('.price-marker__price');
            if (!priceSpan) return;

            const tlSpan = priceSpan.querySelector('span');
            const firstTextNode = priceSpan.childNodes[0];

            if (isTRY) {
                if (tlSpan) tlSpan.style.display = '';
                if (firstTextNode && firstTextNode.nodeType === Node.TEXT_NODE) {
                    const originalPrice = (tryAmount / 1000000).toFixed(1) + 'M';
                    firstTextNode.textContent = '\n      ' + originalPrice + '\n      ';
                }
            } else {
                if (tlSpan) tlSpan.style.display = 'none';
                if (!isNaN(tryAmount) && exchangeRates) {
                    const rate = getRate(selectedCurrency);
                    const convertedAmount = tryAmount * rate;
                    if (firstTextNode && firstTextNode.nodeType === Node.TEXT_NODE) {
                        firstTextNode.textContent = '\n      ' + formatCompactPrice(convertedAmount, selectedCurrency) + '\n      ';
                    }
                }
            }
        });

        // Update map realty card prices (popups)
        const cardPrices = document.querySelectorAll('.map-realty-card__price[data-try-amount]');
        cardPrices.forEach(priceDiv => {
            const convertedSpan = priceDiv.querySelector('.converted-price-card');
            
            if (isTRY) {
                if (convertedSpan) convertedSpan.style.display = 'none';
            } else {
                const tryAmount = parseFloat(priceDiv.dataset.tryAmount);
                if (!isNaN(tryAmount) && exchangeRates) {
                    const rate = getRate(selectedCurrency);
                    const convertedAmount = tryAmount * rate;
                    
                    if (convertedSpan) {
                        convertedSpan.style.display = 'block';
                        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
                    }
                }
            }
        });

        // Update detail page price
        const detailPriceWrap = document.querySelector('.detail-price-wrap[data-try-amount]');
        if (detailPriceWrap) {
            const convertedSpan = detailPriceWrap.querySelector('.converted-price-detail');
            if (isTRY) {
                if (convertedSpan) convertedSpan.style.display = 'none';
            } else {
                const tryAmount = parseFloat(detailPriceWrap.dataset.tryAmount);
                if (!isNaN(tryAmount) && exchangeRates) {
                    const rate = getRate(selectedCurrency);
                    const convertedAmount = tryAmount * rate;
                    if (convertedSpan) {
                        convertedSpan.style.display = 'block';
                        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
                     }
                }
            }
        }

        // Update big photo price
        const bigPhotoPrice = document.querySelector('.big-photo-owner .price[data-try-amount]');
        if (bigPhotoPrice) {
            const convertedSpan = bigPhotoPrice.querySelector('.converted-price-bigphoto');
            if (isTRY) {
                if (convertedSpan) convertedSpan.style.display = 'none';
            } else {
                const tryAmount = parseFloat(bigPhotoPrice.dataset.tryAmount);
                if (!isNaN(tryAmount) && exchangeRates) {
                    const rate = getRate(selectedCurrency);
                    const convertedAmount = tryAmount * rate;
                    if (convertedSpan) {
                        convertedSpan.style.display = 'block';
                        convertedSpan.textContent = formatPrice(convertedAmount, selectedCurrency);
                    }
                }
            }
        }
    }

    // === MUTATION OBSERVER ===

    function observeDOM() {
        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;

                    // List view items
                    if (node.classList?.contains('listing-item')) {
                        processListingElement(node);
                    }
                    const nestedListings = node.querySelectorAll?.('.listing-item');
                    if (nestedListings) {
                        nestedListings.forEach(processListingElement);
                    }

                    // Map markers
                    if (node.classList?.contains('js-price-marker')) {
                        convertMapMarker(node);
                    }
                    const nestedMarkers = node.querySelectorAll?.('.js-price-marker');
                    if (nestedMarkers) {
                        nestedMarkers.forEach(convertMapMarker);
                    }

                    // Map realty cards (popups)
                    if (node.classList?.contains('map-realty-card__inner')) {
                        convertMapRealtyCard(node);
                    }
                    const nestedCards = node.querySelectorAll?.('.map-realty-card__inner');
                    if (nestedCards) {
                        nestedCards.forEach(convertMapRealtyCard);
                    }

                    // Detail page price
                    if (node.classList?.contains('detail-price-wrap') || node.querySelector?.('.detail-price-wrap')) {
                        convertDetailPagePrice();
                    }

                    // Big photo view price
                    if (node.classList?.contains('big-photo-owner') || node.querySelector?.('.big-photo-owner')) {
                        convertBigPhotoPrice();
                    }
                }
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });

        return observer;
    }

    // === UI ===

    function addRateIndicator() {
        const indicator = document.createElement('div');
        indicator.id = 'fx-rate-indicator';
        indicator.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            background: linear-gradient(135deg, #1a237e 0%, #283593 100%);
            color: white;
            padding: 12px 16px;
            border-radius: 10px;
            font-size: 13px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 10000;
            transition: transform 0.2s;
            display: flex;
            flex-direction: column;
            gap: 8px;
        `;

        indicator.innerHTML = `
            <div class="fx-loading">Loading rates...</div>
        `;

        indicator.addEventListener('mouseenter', () => {
            indicator.style.transform = 'scale(1.02)';
        });
        indicator.addEventListener('mouseleave', () => {
            indicator.style.transform = 'scale(1)';
        });

        document.body.appendChild(indicator);
        return indicator;
    }

    function updateRateIndicator(indicator, rates) {
        if (!indicator) return;

        if (rates) {
            const currencyInfo = CURRENCIES[selectedCurrency];
            const rateText = selectedCurrency === 'TRY' 
                ? `${currencyInfo.flag} Original prices`
                : `${currencyInfo.flag} 1 ${selectedCurrency} ≈ ${(1 / rates[selectedCurrency]).toFixed(2)} TL`;

            indicator.style.background = 'linear-gradient(135deg, #1b5e20 0%, #2e7d32 100%)';
            indicator.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <select id="fx-currency-select" style="
                        background: rgba(255,255,255,0.2);
                        border: 1px solid rgba(255,255,255,0.3);
                        border-radius: 6px;
                        color: white;
                        padding: 6px 10px;
                        font-size: 14px;
                        cursor: pointer;
                        outline: none;
                    ">
                        <option value="TRY" ${selectedCurrency === 'TRY' ? 'selected' : ''} style="color: black;">🇹🇷 TRY</option>
                        <option value="GBP" ${selectedCurrency === 'GBP' ? 'selected' : ''} style="color: black;">🇬🇧 GBP</option>
                        <option value="USD" ${selectedCurrency === 'USD' ? 'selected' : ''} style="color: black;">🇺🇸 USD</option>
                        <option value="EUR" ${selectedCurrency === 'EUR' ? 'selected' : ''} style="color: black;">🇪🇺 EUR</option>
                    </select>
                    <span id="fx-rate-display">${rateText}</span>
                </div>
                <div style="font-size: 10px; opacity: 0.7; text-align: right; cursor: pointer;" id="fx-close-btn">click to hide</div>
            `;

            const select = indicator.querySelector('#fx-currency-select');
            select.addEventListener('change', (e) => {
                selectedCurrency = e.target.value;
                GM_setValue('selectedCurrency', selectedCurrency);
                updateAllConvertedPrices();
                updateRateDisplay(indicator, rates);
            });

            const closeBtn = indicator.querySelector('#fx-close-btn');
            closeBtn.addEventListener('click', () => {
                indicator.style.opacity = '0';
                setTimeout(() => indicator.remove(), 200);
            });

        } else {
            indicator.innerHTML = '⚠️ Rates unavailable';
            indicator.style.background = 'linear-gradient(135deg, #b71c1c 0%, #c62828 100%)';
        }
    }

    function updateRateDisplay(indicator, rates) {
        const currencyInfo = CURRENCIES[selectedCurrency];
        const rateDisplay = indicator.querySelector('#fx-rate-display');
        if (rateDisplay) {
            if (selectedCurrency === 'TRY') {
                rateDisplay.textContent = `${currencyInfo.flag} Original prices`;
            } else {
                const inverseRate = (1 / rates[selectedCurrency]).toFixed(2);
                rateDisplay.textContent = `${currencyInfo.flag} 1 ${selectedCurrency} ≈ ${inverseRate} TL`;
            }
        }
    }

    // === INIT ===

    async function init() {
        console.log('[HepsiemlakFX] Initializing...');

        const indicator = addRateIndicator();

        const rates = await fetchExchangeRates();
        updateRateIndicator(indicator, rates);

        if (rates) {
            processAllListings();
            processAllMapMarkers();
            processAllMapRealtyCards();
            convertDetailPagePrice();
            convertBigPhotoPrice();
            observeDOM();
        }

        console.log('[HepsiemlakFX] Ready');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
