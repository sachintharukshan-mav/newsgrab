'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { mockArticles, mockMarketPulse } from '@/lib/mock-data';
import { Article, Category, Language, DateRange, MarketPulse } from '@/lib/types';
import { SECTION_HUBS, TOPIC_HUBS, getTopicHub, filterArticlesForTopic } from '@/lib/topics';
import { MarketTicker } from '@/components/header/MarketTicker';
import { Navbar } from '@/components/header/Navbar';
import { CategoryNav } from '@/components/news/CategoryNav';
import { BentoGrid } from '@/components/news/BentoGrid';
import { PublisherBar } from '@/components/news/PublisherBar';
import { FullArticlePage } from '@/components/news/FullArticlePage';
import { SavedArticlesDrawer } from '@/components/news/SavedArticlesDrawer';
import { AudioFlashBar } from '@/components/audio/AudioFlashBar';
import { InternationalLiveWire } from '@/components/news/InternationalLiveWire';
import { AdBanner } from '@/components/ads/AdBanner';
import { PowerCutBanner } from '@/components/powercut/PowerCutBanner';
import {
  OrganizationJsonLd,
  WebSiteJsonLd,
  NewsArticleJsonLd,
  ItemListJsonLd,
  BreadcrumbJsonLd
} from '@/components/seo/JsonLd';

interface HomeClientProps {
  initialArticles?: Article[];
  serverLang?: Language;
}

export default function HomeClient({
  initialArticles = mockArticles,
  serverLang = 'en',
}: HomeClientProps) {
  const [articles, setArticles] = useState<Article[]>(
    initialArticles && initialArticles.length > 0 ? initialArticles : mockArticles
  );
  const [currentLang, setCurrentLang] = useState<Language>(serverLang);
  const [currentCategory, setCurrentCategory] = useState<Category>('all');
  const [activeTopicSlug, setActiveTopicSlug] = useState<string | null>(null);
  const [selectedPublisher, setSelectedPublisher] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'bento' | 'compact'>('bento');
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [dateRange, setDateRange] = useState<DateRange>('all');
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [marketPulse, setMarketPulse] = useState<MarketPulse>(mockMarketPulse);
  const [savedArticleIds, setSavedArticleIds] = useState<string[]>([]);
  const [isSavedDrawerOpen, setIsSavedDrawerOpen] = useState<boolean>(false);

  // Function to fetch articles for the active language
  const fetchNews = async (lang: Language, isSilent = false) => {
    if (!isSilent) setIsRefreshing(true);
    try {
      const res = await fetch(`/api/news?lang=${lang}`);
      const data = await res.json();
      if (data.articles && data.articles.length > 0) {
        setArticles(data.articles);
        if (data.lastUpdated) {
          setLastUpdated(new Date(data.lastUpdated));
        } else {
          setLastUpdated(new Date());
        }

        // Re-sync deep link if open
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const articleId = params.get('article');
          if (articleId) {
            const foundLive = data.articles.find((a: Article) => a.id === articleId);
            if (foundLive) {
              setSelectedArticle(foundLive);
            } else {
              const foundMock = mockArticles.find((a) => a.id === articleId);
              if (foundMock) setSelectedArticle(foundMock);
            }
          }
        }
      }
    } catch (err) {
      console.warn('News fetch error:', err);
    } finally {
      if (!isSilent) setIsRefreshing(false);
    }
  };

  // On mount: restore saved language preference & check initial deep link
  useEffect(() => {
    let initialLang: Language = 'en';
    if (typeof window !== 'undefined') {
      const pathname = window.location.pathname;
      if (pathname.startsWith('/si/') || pathname === '/si') {
        initialLang = 'si';
      } else if (pathname.startsWith('/ta/') || pathname === '/ta') {
        initialLang = 'ta';
      } else {
        const params = new URLSearchParams(window.location.search);
        const urlLang = params.get('lang') as Language;
        if (urlLang && ['en', 'si', 'ta'].includes(urlLang)) {
          initialLang = urlLang;
        } else {
          const savedLang = localStorage.getItem('newsgrab_lang') as Language;
          if (savedLang && ['en', 'si', 'ta'].includes(savedLang)) {
            initialLang = savedLang;
          }
        }
      }
      const urlTimeRange = new URLSearchParams(window.location.search).get('timeRange') as DateRange;
      const urlCategory = new URLSearchParams(window.location.search).get('category') as Category;
      const urlTopic = new URLSearchParams(window.location.search).get('topic');
      React.startTransition(() => {
        if (urlTimeRange && ['all', '24h', '7d', '30d', '1y'].includes(urlTimeRange)) {
          setDateRange(urlTimeRange);
        }
        if (
          urlCategory &&
          ['all', 'local', 'world', 'breaking', 'economy', 'politics', 'tech', 'sports'].includes(urlCategory)
        ) {
          setCurrentCategory(urlCategory);
        }
        if (urlTopic) {
          const topicConfig = getTopicHub(urlTopic);
          if (topicConfig) {
            setActiveTopicSlug(topicConfig.slug);
            setCurrentCategory(topicConfig.category);
          }
        }
        setCurrentLang(initialLang);
      });
    }

    // If SSR already delivered live articles for this exact language, skip duplicate initial /api/news roundtrip
    if (
      initialLang === serverLang &&
      initialArticles &&
      initialArticles.length > 0 &&
      initialArticles[0]?.id !== mockArticles[0]?.id
    ) {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const articleId = params.get('article');
        if (articleId) {
          const foundLive = initialArticles.find((a: Article) => a.id === articleId);
          if (foundLive) setSelectedArticle(foundLive);
        }
      }
      return;
    }

    const controller = new AbortController();
    fetch(`/api/news?lang=${initialLang}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (data.articles && data.articles.length > 0) {
          setArticles(data.articles);
          setLastUpdated(data.lastUpdated ? new Date(data.lastUpdated) : new Date());

          if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const articleId = params.get('article');
            if (articleId) {
              const foundLive = data.articles.find((a: Article) => a.id === articleId);
              if (foundLive) {
                setSelectedArticle(foundLive);
              } else {
                const foundMock = mockArticles.find((a) => a.id === articleId);
                if (foundMock) setSelectedArticle(foundMock);
              }
            }
          }
        }
      })
      .catch((err: unknown) => {
        if ((err as Error).name !== 'AbortError') {
          console.warn('Initial news fetch error:', err);
        }
      });

    return () => controller.abort();
  }, []);

  const fetchMarketRates = useCallback(async () => {
    try {
      const res = await fetch('/api/rates');
      if (res.ok) {
        const data = await res.json();
        if (data && data.cbslRates && data.cbslRates.length > 0) {
          setMarketPulse(data);
        }
      }
    } catch (err) {
      console.warn('Market pulse fetch error:', err);
    }
  }, []);

  // Load live CBSL, Gold, and Weather rates on initial mount
  useEffect(() => {
    let active = true;
    fetch('/api/rates')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && data.cbslRates && data.cbslRates.length > 0) {
          setMarketPulse(data);
        }
      })
      .catch((err) => {
        console.warn('Market pulse fetch error:', err);
      });

    const frameId = requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem('newsgrab_saved_articles');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setSavedArticleIds(parsed);
          }
        }
      } catch (e) {
        console.warn('Failed to restore saved articles:', e);
      }
    });

    return () => {
      active = false;
      cancelAnimationFrame(frameId);
    };
  }, []);

  const handleToggleSaveArticle = (article: Article) => {
    setSavedArticleIds((prev) => {
      const exists = prev.includes(article.id);
      const updated = exists ? prev.filter((id) => id !== article.id) : [...prev, article.id];
      try {
        localStorage.setItem('newsgrab_saved_articles', JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed to save to localStorage:', e);
      }
      return updated;
    });
  };

  const handleRemoveSavedArticle = (articleId: string) => {
    setSavedArticleIds((prev) => {
      const updated = prev.filter((id) => id !== articleId);
      try {
        localStorage.setItem('newsgrab_saved_articles', JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed to update localStorage:', e);
      }
      return updated;
    });
  };

  const handleClearAllSaved = () => {
    setSavedArticleIds([]);
    try {
      localStorage.removeItem('newsgrab_saved_articles');
    } catch (e) {
      console.warn('Failed to clear saved articles:', e);
    }
  };

  // When switching language, persist and load fresh dispatches
  const handleLanguageChange = (newLang: Language) => {
    setCurrentLang(newLang);
    setSelectedPublisher('all');
    if (typeof window !== 'undefined') {
      localStorage.setItem('newsgrab_lang', newLang);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('lang');
        const currentPath = url.pathname.replace(/^\/(?:si|ta)(?:\/|$)/, '/');
        if (newLang === 'si') {
          url.pathname = currentPath === '/' ? '/si' : `/si${currentPath}`;
        } else if (newLang === 'ta') {
          url.pathname = currentPath === '/' ? '/ta' : `/ta${currentPath}`;
        } else {
          url.pathname = currentPath;
        }
        window.history.pushState({}, '', url.pathname + url.search);
      } catch {}
    }
    fetchNews(newLang);
  };

  // Automated 90-second background polling cycle
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchNews(currentLang, true);
      }
    }, 90000); // 90s cadence

    return () => clearInterval(timer);
  }, [currentLang]);

  const handleManualRefresh = () => {
    fetchNews(currentLang, false);
    fetchMarketRates();
  };

  // Filter articles strictly by the selected Category / Domain or Active Topic Hub
  const categoryArticles = useMemo(() => {
    if (activeTopicSlug) {
      return filterArticlesForTopic(articles, activeTopicSlug);
    }
    return articles.filter((article) => {
      if (currentCategory === 'breaking') {
        return article.isBreaking || article.category === 'breaking';
      } else if (currentCategory === 'local') {
        return (article.region || 'local') === 'local';
      } else if (currentCategory === 'world') {
        return article.region === 'world';
      } else if (currentCategory !== 'all') {
        return article.category === currentCategory;
      }
      return true;
    });
  }, [articles, currentCategory, activeTopicSlug]);

  // Dynamically compute publisher counts strictly for the ACTIVE category's relevant news
  const publisherCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    categoryArticles.forEach((a) => {
      counts[a.publisherName] = (counts[a.publisherName] || 0) + 1;
    });
    return counts;
  }, [categoryArticles]);

  const handleSelectCategory = (cat: Category) => {
    setCurrentCategory(cat);
    setActiveTopicSlug(null);
    setSelectedPublisher('all');
    if (typeof window !== 'undefined') {
      const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
      const targetUrl = cat === 'all' ? (langPrefix || '/') : `${langPrefix}/category/${cat}`;
      window.history.pushState({}, '', targetUrl);
    }
  };

  const handleSelectTopic = (topicSlug: string | null) => {
    if (!topicSlug) {
      setActiveTopicSlug(null);
      setCurrentCategory('all');
      setSelectedPublisher('all');
      if (typeof window !== 'undefined') {
        const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
        window.history.pushState({}, '', langPrefix || '/');
      }
      return;
    }

    const topicConfig = getTopicHub(topicSlug);
    if (topicConfig) {
      setActiveTopicSlug(topicConfig.slug);
      setCurrentCategory(topicConfig.category);
      setSelectedPublisher('all');
      if (typeof window !== 'undefined') {
        const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
        window.history.pushState({}, '', `${langPrefix}/topic/${topicConfig.slug}`);
      }
    }
  };

  // Handle opening an article fully across the page with browser history sync
  const handleOpenArticle = (article: Article) => {
    setSelectedArticle(article);
    if (typeof window !== 'undefined') {
      const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
      window.history.pushState({ articleId: article.id }, '', `${langPrefix}/article/${encodeURIComponent(article.id)}`);
    }
  };

  const handleBackToFrontPage = () => {
    setSelectedArticle(null);
    if (typeof window !== 'undefined') {
      const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
      window.history.pushState(null, '', langPrefix || '/');
    }
  };

  const handleDateRangeChange = (range: DateRange) => {
    setDateRange(range);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (range === 'all') {
        url.searchParams.delete('timeRange');
      } else {
        url.searchParams.set('timeRange', range);
      }
      window.history.pushState(null, '', url.pathname + url.search);
    }
  };

  const handleResetFilters = () => {
    setCurrentCategory('all');
    setActiveTopicSlug(null);
    setSelectedPublisher('all');
    setSearchQuery('');
    setDateRange('all');
    if (typeof window !== 'undefined') {
      const langPrefix = currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : '';
      window.history.pushState({}, '', langPrefix || '/');
    }
  };

  const savedArticles = useMemo(() => {
    return savedArticleIds
      .map((id) => articles.find((a) => a.id === id) || mockArticles.find((a) => a.id === id))
      .filter((a): a is Article => Boolean(a));
  }, [articles, savedArticleIds]);

  const handleLogoClick = () => {
    setSelectedArticle(null);
    handleResetFilters();
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    if (query.trim() && selectedArticle) {
      setSelectedArticle(null);
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', window.location.pathname);
      }
    }
  };

  // Sync with browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const articleId = params.get('article');
      if (articleId) {
        const found = articles.find((a) => a.id === articleId);
        if (found) setSelectedArticle(found);
      } else {
        setSelectedArticle(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [articles]);

  const effectivePublisher = selectedPublisher === 'all' || publisherCounts[selectedPublisher] ? selectedPublisher : 'all';

  // Filter within the active category based on Publisher, Search query, and Language
  const filteredArticles = useMemo(() => {
    return categoryArticles.filter((article) => {
      // Publisher filter
      if (effectivePublisher !== 'all') {
        if (article.publisherName.toLowerCase() !== effectivePublisher.toLowerCase()) return false;
      }

      // Historical Date-Range Scope filter
      if (dateRange !== 'all') {
        const pubTime = new Date(article.publishedAt).getTime();
        if (!isNaN(pubTime)) {
          const nowMs = lastUpdated.getTime();
          const cutoffMs =
            dateRange === '24h' ? nowMs - 24 * 60 * 60 * 1000 :
            dateRange === '7d' ? nowMs - 7 * 24 * 60 * 60 * 1000 :
            dateRange === '30d' ? nowMs - 30 * 24 * 60 * 60 * 1000 :
            nowMs - 365 * 24 * 60 * 60 * 1000;
          if (pubTime < cutoffMs) return false;
        }
      }

      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const titleText = (article.title?.[currentLang] || article.title?.en || '').toLowerCase();
        const summaryText = (article.summary?.[currentLang] || article.summary?.en || '').toLowerCase();
        const publisher = (article.publisherName || '').toLowerCase();
        return titleText.includes(q) || summaryText.includes(q) || publisher.includes(q);
      }

      return true;
    });
  }, [categoryArticles, effectivePublisher, searchQuery, currentLang, dateRange, lastUpdated]);

  const categoryWireTitles: Record<Category, Record<Language, string>> = {
    all: { en: 'Front Page Dispatches', si: 'මුල් පිටුවේ පුවත්', ta: 'முகப்பு செய்திகள்' },
    local: { en: '🇱🇰 Sri Lanka National Wire', si: '🇱🇰 ශ්‍රී ලංකා ජාතික පුවත්', ta: '🇱🇰 இலங்கை தேசிய செய்திகள்' },
    world: { en: '🌐 World Intelligence Wire', si: '🌐 ලෝක පුවත් සේවය', ta: '🌐 சர்வதேச செய்திகள்' },
    economy: { en: '📊 Economy & Financial Markets', si: '📊 ආර්ථික හා මූල්‍ය වෙළඳපොළ', ta: '📊 பொருளாதாரம் & நிதிச் சந்தை' },
    politics: { en: '🏛️ National Politics & Governance', si: '🏛️ ජාතික දේශපාලනය සහ රාජ්‍ය පාලනය', ta: '🏛️ தேசிய அரசியல் & ஆட்சி' },
    sports: { en: '🏏 Cricket & Sports Desk', si: '🏏 ක්‍රිකට් සහ ක්‍රීඩා පුවත්', ta: '🏏 கிரிக்கெட் & விளையாட்டு' },
    tech: { en: '⚡ Technology & Digital Economy', si: '⚡ තාක්ෂණය සහ ඩිජිටල් ආර්ථිකය', ta: '⚡ தொழில்நுட்பம் & டிஜிட்டல்' },
    breaking: { en: '🚨 Urgent & Developing Alerts', si: '🚨 උණුසුම් පුවත් නිවේදන', ta: '🚨 முக்கிய செய்திகள்' }
  };

  const dateRangeLabels: Record<DateRange, Record<Language, string>> = {
    all: { en: 'All Time', si: 'සියලුම', ta: 'அனைத்தும்' },
    '24h': { en: 'Past 24 Hours', si: 'පසුගිය පැය 24', ta: 'கடந்த 24 மணி' },
    '7d': { en: 'Past 7 Days', si: 'පසුගිය දින 7', ta: 'கடந்த 7 நாட்கள்' },
    '30d': { en: 'Past 30 Days', si: 'පසුගිය දින 30', ta: 'கடந்த 30 நாட்கள்' },
    '1y': { en: 'Past Year Archive', si: 'පසුගිය වසරේ ලේඛනාගාරය', ta: 'கடந்த 1 வருட ஆவணம்' }
  };

  const uiText = {
    reset: { en: 'Reset to Front Page', si: 'මුල් පිටුවට', ta: 'முகப்பிற்குத் திரும்பு' },
    dispatches: { en: 'dispatches across', si: 'පුවත් · මාධ්‍ය ආයතන', ta: 'செய்திகள் · ஊடகங்கள்' },
    newsrooms: { en: 'newsrooms', si: 'මගින්', ta: 'மூலம்' }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-main)] transition-colors duration-200">
      {/* Schema.org Rich Results Structured Data */}
      <OrganizationJsonLd currentLang={currentLang} />
      <WebSiteJsonLd />
      {selectedArticle ? (
        <>
          <NewsArticleJsonLd article={selectedArticle} currentLang={currentLang} />
          <BreadcrumbJsonLd
            category={selectedArticle.category}
            currentLang={currentLang}
            articleTitle={selectedArticle.title[currentLang] || selectedArticle.title.en}
            articleId={selectedArticle.id}
          />
        </>
      ) : (
        <>
          <ItemListJsonLd articles={filteredArticles} currentLang={currentLang} />
          <BreadcrumbJsonLd category={currentCategory} currentLang={currentLang} />
        </>
      )}

      {/* 1. Bloomberg/FT Style Financial Ticker */}
      <MarketTicker pulse={marketPulse} currentLang={currentLang} />

      {/* 2. Newspaper Broadsheet Masthead with Live Feed Status */}
      <Navbar
        currentLang={currentLang}
        onLanguageChange={handleLanguageChange}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        dateRange={dateRange}
        onDateRangeChange={handleDateRangeChange}
        lastUpdated={lastUpdated}
        isRefreshing={isRefreshing}
        onManualRefresh={handleManualRefresh}
        onLogoClick={handleLogoClick}
        savedCount={savedArticleIds.length}
        onOpenSavedDrawer={() => setIsSavedDrawerOpen(true)}
        isHomePage={!selectedArticle}
      />

      {/* Grid Alert: Sri Lanka Rotational Power Cut Live Utility Bar */}
      <PowerCutBanner />

      {/* 3. Main Content: Full Article Page (Across Entire View) OR Front Page Broadsheet */}
      {selectedArticle ? (
        <FullArticlePage
          article={selectedArticle}
          currentLang={currentLang}
          onBack={handleBackToFrontPage}
          onSelectRelatedArticle={handleOpenArticle}
          allArticles={articles}
          isSaved={savedArticleIds.includes(selectedArticle.id)}
          onToggleSave={handleToggleSaveArticle}
        />
      ) : (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Top Leaderboard / Billboard Ad Slot (Google AdSense & Certified Ad Networks) */}
          <div className="pb-2 empty:hidden">
            <AdBanner
              format="billboard"
              slotId="home-top-billboard"
              adSlot={process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOP_LEADERBOARD}
            />
          </div>

          {/* Category & Topic Navigation Bar */}
          <CategoryNav
            currentCategory={currentCategory}
            onSelectCategory={handleSelectCategory}
            currentLang={currentLang}
            viewMode={viewMode}
            onToggleViewMode={setViewMode}
            dateRange={dateRange}
            onSelectDateRange={handleDateRangeChange}
            activeTopicSlug={activeTopicSlug || undefined}
            onSelectTopic={handleSelectTopic}
          />

          {/* Active Category / Topic Scope & Historical Filter Status Banner */}
          {(activeTopicSlug || currentCategory !== 'all' || dateRange !== 'all') && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 mb-3 border-b border-[var(--border-line)] text-xs font-mono text-[var(--text-muted)] gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-2 h-2 rounded-full bg-[var(--accent-crimson)] animate-pulse" />
                <span className={`text-[var(--text-main)] font-bold uppercase tracking-wider ${currentLang === 'si' ? 'font-sinhala' : ''} ${currentLang === 'ta' ? 'font-tamil' : ''}`}>
                  {activeTopicSlug && getTopicHub(activeTopicSlug)
                    ? `📌 ${getTopicHub(activeTopicSlug)!.title[currentLang]}`
                    : categoryWireTitles[currentCategory][currentLang]}
                </span>
                {dateRange !== 'all' && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 font-semibold text-[11px] font-mono">
                    ⏱️ {dateRangeLabels[dateRange][currentLang]}
                  </span>
                )}
                <span className="text-[var(--text-faint)]">|</span>
                <span className="text-[var(--text-muted)]">
                  {filteredArticles.length} {uiText.dispatches[currentLang]} {Object.keys(publisherCounts).length} {uiText.newsrooms[currentLang]}
                </span>
              </div>

              <button
                onClick={handleResetFilters}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] text-[11px] underline underline-offset-2 cursor-pointer transition-colors self-start sm:self-auto"
              >
                {uiText.reset[currentLang]}
              </button>
            </div>
          )}

          {/* 60-Second Audio Flash Player Deck */}
          <AudioFlashBar
            articles={filteredArticles}
            currentLang={currentLang}
            onOpenArticle={handleOpenArticle}
          />

          {/* 24/7 International Newsroom Live Streams */}
          <InternationalLiveWire
            currentLang={currentLang}
          />

          {/* Newsroom Publisher Filter Strip (Dynamic to Active Category) */}
          <PublisherBar
            selectedPublisher={effectivePublisher}
            onSelectPublisher={setSelectedPublisher}
            publisherCounts={publisherCounts}
            totalCount={categoryArticles.length}
            currentLang={currentLang}
          />

          {/* Lead Story, Grid, and The Colombo Wire */}
          <BentoGrid
            articles={filteredArticles}
            currentLang={currentLang}
            onOpenQuickRead={handleOpenArticle}
            viewMode={viewMode}
            onResetFilters={handleResetFilters}
            savedArticleIds={savedArticleIds}
            onToggleSave={handleToggleSaveArticle}
          />

          {/* Bottom Multiplex / Sponsored Stories Grid (High Engagement & RPM) */}
          <div className="pt-8 pb-2 border-t border-white/[0.06] empty:hidden">
            <AdBanner
              format="multiplex"
              slotId="home-bottom-multiplex"
              adSlot={process.env.NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX}
            />
          </div>
        </main>
      )}

      {/* Saved Dispatches & Reading Queue Slide-Over Drawer */}
      <SavedArticlesDrawer
        isOpen={isSavedDrawerOpen}
        onClose={() => setIsSavedDrawerOpen(false)}
        savedArticles={savedArticles}
        onRemoveArticle={handleRemoveSavedArticle}
        onClearAll={handleClearAllSaved}
        onSelectArticle={handleOpenArticle}
        currentLang={currentLang}
      />

      {/* 5. Authoritative Newspaper Broadsheet Footer (Google News & Search Console Compliant) */}
      <footer className="w-full border-t border-[var(--border-line)] bg-[var(--footer-bg)] py-14 text-xs text-[var(--text-muted)] transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-10 border-b border-[var(--border-line)]">
            {/* Column 1: Masthead & Mission */}
            <div className="space-y-3">
              <Link
                href="/"
                prefetch={false}
                onClick={handleLogoClick}
                className="inline-block group cursor-pointer transition-opacity hover:opacity-90"
                title="LANKA DISPATCH Front Page"
                aria-label="LANKA DISPATCH Front Page"
              >
                <div className="text-xl font-extrabold text-[var(--text-main)] font-headline uppercase tracking-tight">
                  LANKA<span className="text-[var(--accent-crimson)]">DISPATCH</span>
                </div>
              </Link>
              <p className="text-[var(--text-body)] text-xs leading-relaxed">
                Independent trilingual digital newsroom and editorial aggregator for Sri Lanka and the global diaspora. Syndicating national dispatches in English, Sinhala, and Tamil with verified Central Bank fixing indicators.
              </p>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                <span>Bureau: Colombo 01, Sri Lanka</span>
              </div>
            </div>

            {/* Column 2: Newsrooms & Syndication */}
            <div className="space-y-2 font-mono text-[11px]">
              <div className="font-bold text-[var(--text-main)] uppercase tracking-wider text-xs font-sans">
                Syndicated Wire (15)
              </div>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[var(--text-muted)]">
                <li className="text-[var(--text-main)] font-semibold">Reuters (World)</li>
                <li className="text-[var(--text-main)] font-semibold">BBC World News</li>
                <li className="text-[var(--text-main)] font-semibold">The Guardian (World)</li>
                <li>Ada Derana (EN/SI)</li>
                <li>Hiru News (EN/SI/TA)</li>
                <li>Daily Mirror</li>
                <li>Virakesari (TA)</li>
                <li>BBC Sinhala &amp; Tamil</li>
                <li>NewsFirst</li>
                <li>Daily FT</li>
                <li>NewsWire</li>
                <li>EconomyNext</li>
                <li>The Island</li>
                <li>Sri Lanka Mirror</li>
                <li>LBO</li>
              </ul>
            </div>

            {/* Column 3: Standards & Editorial Policies (Google News Trust Indicators) */}
            <div className="space-y-2 font-mono text-[11px]">
              <div className="font-bold text-[var(--text-main)] uppercase tracking-wider text-xs font-sans">
                Editorial Transparency
              </div>
              <ul className="space-y-1.5 text-[var(--text-muted)]">
                <li id="editorial-policy">
                  <Link href="/about#editorial-policy" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">
                    <span className="text-[var(--text-main)] font-semibold underline underline-offset-2">Editorial Policy:</span> Direct original attribution &amp; fair use wire reporting.
                  </Link>
                </li>
                <li id="corrections-policy">
                  <Link href="/about#corrections-policy" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">
                    <span className="text-[var(--text-main)] font-semibold underline underline-offset-2">Corrections:</span> Updates reflect publisher modifications immediately.
                  </Link>
                </li>
                <li id="ethics-policy">
                  <Link href="/about#ethics-policy" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">
                    <span className="text-[var(--text-main)] font-semibold underline underline-offset-2">Ethics &amp; Masthead:</span> Non-partisan, impartial multi-source perspective indexing.
                  </Link>
                </li>
                <li id="diversity-policy">
                  <Link href="/about#diversity-policy" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">
                    <span className="text-[var(--text-main)] font-semibold underline underline-offset-2">Diversity:</span> Unbiased trilingual coverage (සිංහල · தமிழ் · English).
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 4: Contact & Grievances */}
            <div className="space-y-2 font-mono text-[11px]">
              <div className="font-bold text-[var(--text-main)] uppercase tracking-wider text-xs font-sans">
                Newsdesk &amp; Contact
              </div>
              <ul className="space-y-1.5 text-[var(--text-muted)]">
                <li>Editorial Desk: <span className="text-[var(--text-main)]">desk@lankadispatch.com</span></li>
                <li>Corrections Desk: <a href="mailto:corrections@lankadispatch.com" className="text-[var(--text-main)] hover:text-rose-500 underline underline-offset-2">corrections@lankadispatch.com</a></li>
                <li>Advertising &amp; SSPs: <span className="text-[var(--text-main)]">advertising@lankadispatch.com</span></li>
                <li>Press Releases: <span className="text-[var(--text-main)]">wire@lankadispatch.com</span></li>
                <li>Legal &amp; Grievances: <span className="text-[var(--text-main)]">legal@lankadispatch.com</span></li>
                <li>Compliance: <Link href="/about" prefetch={false} className="text-[var(--text-main)] hover:text-[var(--accent-crimson)] underline underline-offset-2">About Us</Link> · <Link href="/privacy" prefetch={false} className="text-[var(--text-main)] hover:text-[var(--accent-crimson)] underline underline-offset-2">Privacy Policy</Link> · <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('newsgrab:open-cookie-consent'))} className="text-[var(--text-main)] hover:text-[var(--accent-crimson)] underline underline-offset-2 cursor-pointer">Cookie Preferences</button> · <Link href="/terms" prefetch={false} className="text-[var(--text-main)] hover:text-[var(--accent-crimson)] underline underline-offset-2">Terms</Link> · <a href="/ads.txt" className="text-[var(--text-main)] hover:text-[var(--accent-crimson)] underline underline-offset-2">ads.txt</a></li>
                <li className="pt-1 text-[10px] text-emerald-500 dark:text-emerald-400">● 24/7 Automated Ingestion Active</li>
              </ul>
            </div>
          </div>

          {/* Section Desks & Topic Intelligence Hubs Index (Crawlable Internal Link Directory) */}
          <div className="py-6 border-b border-[var(--border-line)] space-y-4 font-mono text-[11px]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-bold text-[var(--text-main)] uppercase tracking-wider font-sans text-xs">
                Section Desks:
              </span>
              {Object.values(SECTION_HUBS).map((sec) => (
                <Link
                  key={sec.slug}
                  href={`${currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : ''}/category/${sec.slug}`}
                  prefetch={false}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] underline-offset-2 hover:underline transition-colors"
                >
                  {sec.title[currentLang]}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-bold text-[var(--text-main)] uppercase tracking-wider font-sans text-xs">
                Topic Hubs:
              </span>
              {Object.values(TOPIC_HUBS).map((top) => (
                <Link
                  key={top.slug}
                  href={`${currentLang === 'si' ? '/si' : currentLang === 'ta' ? '/ta' : ''}/topic/${top.slug}`}
                  prefetch={false}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] underline-offset-2 hover:underline transition-colors"
                >
                  {top.shortLabel[currentLang]}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 border-t border-[var(--border-line)]/50">
              <span className="font-bold text-[var(--text-main)] uppercase tracking-wider font-sans text-xs">
                In-Depth Special Reports:
              </span>
              <Link
                href="/guides/sri-lanka-personal-income-tax-guide-2025"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-blue-500 underline-offset-2 hover:underline transition-colors"
              >
                Sri Lanka Personal Income Tax &amp; APIT Slabs 2025/2026 Guide
              </Link>
              <Link
                href="/guides/sri-lanka-fuel-pricing-formula-explained"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-emerald-500 underline-offset-2 hover:underline transition-colors"
              >
                Sri Lanka Fuel Pricing Formula Explained (Platts to Pump)
              </Link>
              <Link
                href="/guides/sri-lanka-epf-etf-contribution-guide"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-amber-500 underline-offset-2 hover:underline transition-colors"
              >
                EPF &amp; ETF Sri Lanka 23% Contribution Guide
              </Link>
              <Link
                href="/guides"
                prefetch={false}
                className="text-rose-500 font-semibold underline-offset-2 hover:underline transition-colors"
              >
                All Special Reports &rarr;
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 border-t border-[var(--border-line)]/50">
              <span className="font-bold text-[var(--text-main)] uppercase tracking-wider font-sans text-xs">
                Daily Market Utilities:
              </span>
              <Link
                href="/calculators/sri-lanka-salary-tax-calculator"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-blue-500 underline-offset-2 hover:underline transition-colors font-semibold"
              >
                Sri Lanka Salary &amp; APIT Tax Calculator (2025/2026)
              </Link>
              <Link
                href="/markets/usd-to-lkr-rate-today"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-rose-500 underline-offset-2 hover:underline transition-colors"
              >
                USD to LKR Exchange Rates Today
              </Link>
              <Link
                href="/markets/gold-price-sri-lanka-today"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-amber-500 underline-offset-2 hover:underline transition-colors"
              >
                Sri Lanka Gold Price Today (24K &amp; 22K)
              </Link>
              <Link
                href="/utility/fuel-and-power-sri-lanka"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-emerald-500 underline-offset-2 hover:underline transition-colors"
              >
                Sri Lanka Fuel Prices Today (CPC / LIOC)
              </Link>
              <Link
                href="/powercut"
                prefetch={false}
                className="text-[var(--text-muted)] hover:text-amber-500 underline-offset-2 hover:underline transition-colors"
              >
                CEB Power Cut Schedule Map
              </Link>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] font-mono text-[var(--text-muted)]">
            <div>
              &copy; {new Date().getFullYear()} LANKA DISPATCH Media Network. All wire stories and original reporting remain the copyright of their respective publishers.
            </div>
            <div className="flex items-center gap-4">
              <Link href="/about" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">About</Link>
              <span>•</span>
              <Link href="/contact" prefetch={false} className="hover:text-[var(--text-main)] transition-colors font-semibold text-rose-500">Contact</Link>
              <span>•</span>
              <Link href="/privacy" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">Privacy</Link>
              <span>•</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('newsgrab:open-cookie-consent'))}
                className="hover:text-[var(--text-main)] transition-colors cursor-pointer"
              >
                Cookie Preferences
              </button>
              <span>•</span>
              <Link href="/terms" prefetch={false} className="hover:text-[var(--text-main)] transition-colors">Terms</Link>
              <span>•</span>
              <a href="/ads.txt" className="hover:text-[var(--text-main)] transition-colors">ads.txt</a>
              <span>•</span>
              <span>Colombo, Sri Lanka</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
