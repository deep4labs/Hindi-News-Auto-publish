// Agyan360 Newsroom automation (Google Apps Script; no n8n). RSS -> Groq original Hindi story -> Gemini image API -> WP post -> Sheets log -> Telegram.
// AI text failover order: Groq primary -> Gemini 3.8 Flash -> OpenRouter (set OPENROUTER_MODEL to a currently available free model). Providers without keys are skipped. Add Script Properties: GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, OPENROUTER_MODEL, WP_ACCESS_TOKEN, WP_SITE, SHEET_ID, AGYAN360_API_URL, AGYAN360_AUTOMATION_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID. TELEGRAM_CHANNEL_ID must be a channel username (@name) or private channel ID (-100…). Categories deliberately exclude National/International.
// Save this file in your actual Apps Script project, run setup(), authorize, then manually run runNewsPipeline() to test. GitHub commit alone doesn't deploy/activate.
const C={site:'agyan360.wordpress.com',wp:'https://public-api.wordpress.com/rest/v1.1/sites/',groq:'https://api.groq.com/openai/v1/chat/completions',model:'openai/gpt-oss-120b',imageApi:'https://agyan360-factcheck-api.onrender.com',mins:80,status:'publish',telegramChannel:'@agyan360',dailyTarget:18,galleryTarget:25,galleryBatch:2,imageRequired:true,cats:['News','Technology','AI News','AI Tools','AI How-To','AI Tutorials','AI Hacks & Tips','AI Comparisons','AI Explainers','AI Research','AI Models & Releases','AI Agents','AI Automation','AI Business & Economy','AI Careers & Jobs','AI Education','AI Startups','AI Success Stories','AI Use Cases','AI Product Reviews','AI Events','AI for Work','AI for Students & Kids','AI for Home & Family','AI for Seniors','AI for Creators','AI for Small Business','AI Safety & Privacy','AI Health & Accessibility','How-To Guides','Science & Explainers'],feeds:[
 ['AI_NEWS','https://news.google.com/rss/search?q=(AI+model+launch+OR+AI+research+breakthrough+OR+AI+policy+OR+AI+safety+OR+AI+industry+major+update)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_TOOLS','https://news.google.com/rss/search?q=(AI+tool+launch+OR+AI+software+release+OR+AI+app+review+OR+AI+productivity+tool)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_WORK_PRO','https://news.google.com/rss/search?q=(AI+for+work+OR+AI+workflow+OR+AI+professional+productivity+OR+AI+office+automation+OR+AI+for+developers+OR+AI+for+teachers)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_STUDENTS_KIDS','https://news.google.com/rss/search?q=(AI+education+OR+AI+for+students+OR+AI+learning+tools+OR+AI+literacy+children+OR+AI+tutoring+school)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_HOME_FAMILY','https://news.google.com/rss/search?q=(AI+at+home+OR+AI+for+households+OR+AI+family+assistant+OR+AI+meal+planning+OR+AI+homework+help+OR+AI+personal+organization)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_SENIORS_ACCESS','https://news.google.com/rss/search?q=(AI+for+older+adults+OR+AI+accessibility+OR+AI+voice+assistant+elderly+OR+AI+assistive+technology+OR+AI+digital+inclusion)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_BUSINESS','https://news.google.com/rss/search?q=(AI+small+business+OR+AI+customer+service+OR+AI+business+automation+OR+AI+SME+OR+AI+jobs+skills+workforce)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_CREATORS','https://news.google.com/rss/search?q=(AI+for+creators+OR+AI+video+editing+OR+AI+design+workflow+OR+AI+writing+tools+OR+AI+content+creation)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_HEALTH_CARE','https://news.google.com/rss/search?q=(AI+healthcare+use+case+OR+AI+medical+research+OR+AI+health+accessibility+OR+AI+patient+support)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_PRIVACY_SAFETY','https://news.google.com/rss/search?q=(AI+privacy+OR+AI+security+OR+AI+scam+OR+AI+deepfake+OR+AI+safety+research+OR+AI+regulation)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_AGENTS_AUTOMATION','https://news.google.com/rss/search?q=(AI+agent+OR+agentic+AI+workflow+OR+AI+automation+system+OR+AI+computer+use+agent)&hl=en-IN&gl=IN&ceid=IN:en'],
 ['AI_RESEARCH_OPENAI','https://openai.com/news/rss.xml'],
 ['AI_RESEARCH_GOOGLE','https://blog.google/technology/ai/rss/'],
 ['AI_RESEARCH_HF','https://huggingface.co/blog/feed.xml'],
 ['AI_DIRECT_VERGE','https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
 ['AI_DIRECT_ARSTECH','https://feeds.arstechnica.com/arstechnica/technology-lab'],
 ['AI_DIRECT_TECHCRUNCH','https://techcrunch.com/category/artificial-intelligence/feed/'],
 ['AI_DIRECT_BBC_TECH','https://feeds.bbci.co.uk/news/technology/rss.xml']]}
const H=['Time','Status','Feed','RSS Title','Source URL','Article','Category','WP ID','WP URL','Image ID','Notes'];
function setup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('WP_SITE')) p.setProperty('WP_SITE', C.site);
  if (!p.getProperty('AGYAN360_API_URL')) p.setProperty('AGYAN360_API_URL', C.imageApi);
  if (!p.getProperty('AUTO_RUN_ENABLED')) p.setProperty('AUTO_RUN_ENABLED', 'false');
  const sheet = logSheet();
  if (!sheet.getLastRow()) sheet.appendRow(H);
  Logger.log('Setup complete. Automation is paused by default. Run runNewsPipeline() manually; use startAutoRun() only when ready.');
}
function runNewsPipeline(){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { nextRun(); return; }
  try {
    const props = PropertiesService.getScriptProperties();
    const groqKey = props.getProperty('GROQ_API_KEY') || '';
    const wpToken = credential_(props, 'WP_ACCESS_TOKEN', 'WordPress');
    const site = props.getProperty('WP_SITE') || C.site;
    if (dailyPublishedTotal_() >= C.dailyTarget) {
      log('DAILY_TARGET_REACHED','','','','','','','','',
        'Daily public-post target reached (' + C.dailyTarget + '). Pipeline stopped before fetching or publishing another story.');
      return;
    }
    const seen = seenLinks();
    const runSeen = new Set(); // Also deduplicate across feeds within this execution.
    const all = [];

    fetchFeedsBatch(C.feeds).forEach(function(feedResult) {
      const feedConfig = feedResult.config;
      try {
        if (feedResult.error) throw Error(feedResult.error);
        const items = feedResult.items.slice(0, 20);
        const stats = { fetched: items.length, accepted: 0, duplicate: 0, blocked: 0, noUrl: 0, rejectionReasons: {} };
        items.forEach(function(item) {
          const urlKey = norm(item.link || item.id || '');
          const titleKey = norm(item.title || '');
          if (!urlKey) {
            stats.noUrl++;
            return;
          }
          if (seen.has('url:' + urlKey) || seen.has('title:' + titleKey) ||
              runSeen.has('url:' + urlKey) || runSeen.has('title:' + titleKey)) {
            stats.duplicate++;
            return;
          }
          if (blocked(item.link)) {
            stats.blocked++;
            return;
          }
          const candidate = Object.assign({}, item, {
            ft: feedConfig[0],
            key: urlKey,
            author: item.author || publisherNameForFeed(feedConfig[0]),
            publisherUrl: item.publisherUrl || item.link
          });
          const rejection = sourceEligibilityReason(candidate);
          if (rejection) {
            stats.rejectionReasons[rejection] = (stats.rejectionReasons[rejection] || 0) + 1;
            return;
          }
          runSeen.add('url:' + urlKey);
          runSeen.add('title:' + titleKey);
          all.push(candidate);
          stats.accepted++;
        });
        const reasonSummary = Object.keys(stats.rejectionReasons).map(function(reason) {
          return reason + ': ' + stats.rejectionReasons[reason];
        }).join(' | ') || 'none';
        log('FEED_SCAN', feedConfig[0], '', '', '', '', '', '', '',
          'Fetched=' + stats.fetched +
          '; accepted=' + stats.accepted +
          '; duplicate=' + stats.duplicate +
          '; rejected_reasons=' + reasonSummary +
          '; blocked=' + stats.blocked +
          '; missing_url=' + stats.noUrl);
      } catch (err) {
        log('FEED_ERROR', feedConfig[0], '', '', '', '', '', '', '', String(err.message || err));
      }
    });

    sortCandidates_(all);
    if (!all.length) {
      log('NO_ITEMS','','','','','','','','','No candidates accepted. Review the FEED_SCAN rows immediately above for per-feed counts, and FEED_ERROR rows for fetch failures.');
      return;
    }

    const candidateDeadline = Date.now() + 4 * 60 * 1000;
    for (let i = 0; i < Math.min(all.length, 10); i++) {
      if (Date.now() >= candidateDeadline) {
        log('RUN_TIME_BUDGET_REACHED','','','','','','','','',
          'Stopped before the next candidate to keep the execution within a safe runtime budget.');
        break;
      }
      const item = all[i];
      try {
        const story = fetchPublisherArticle(item);
        if (!story) continue;

        const article = makeArticle(story, groqKey);
        if (!article || article.reject || !C.cats.includes(article.category)) {
          log('REJECT',story.ft,story.title,story.link,article && article.title || '',
              article && article.category || '','','','',
              article && (article.rejection_reason || article.reason) ||
              'AI rejected the publisher article or returned an invalid category');
          continue;
        }
        check(article, story);

        let imageId = '';
        try {
          imageId = makeImage(article, wpToken);
          log('IMAGE_GENERATED',story.ft,story.title,story.link,article.title,article.category,
              '','','','Fresh article-specific image generated by configured image provider');
        } catch (imageErr) {
          log('IMAGE_GENERATION_FAILED',story.ft,story.title,story.link,article.title,article.category,
              '','','',String(imageErr.message || imageErr).slice(0,500));
          try {
            imageId = makeGalleryImage(article, wpToken);
          } catch (galleryErr) {
            log('IMAGE_ERROR',story.ft,story.title,story.link,article.title,article.category,
                '','','','AI generation and relevant non-repeating gallery fallback both failed: '+
                String(galleryErr.message || galleryErr).slice(0,450));
            if (C.imageRequired) continue;
          }
        }

        // Podcast generation is intentionally disabled. No audio API call is made.
        const post = makePost(article, site, wpToken, imageId);
        // A WordPress post is confirmed public before this block. Never continue to
        // another candidate because a Sheet write or channel broadcast failed afterwards.
        try { markSeen(item.key); }
        catch (seenErr) { Logger.log('PUBLISHED_DEDUPE_MARK_FAILED ' + String(seenErr.message || seenErr)); }
        try { recordPublishedAngle_(item,article); }
        catch (angleErr) { Logger.log('PUBLISHED_ANGLE_COUNT_FAILED ' + String(angleErr.message || angleErr)); }
        try {
          log('PUBLISHED',story.ft,story.title,story.link,article.title,article.category,
              post.ID || post.id || '',post.URL || post.link || '',imageId,
              'WordPress post published; Telegram channel broadcast attempted');
        } catch (logErr) {
          Logger.log('PUBLISHED_LOG_ERROR ' + String(logErr.message || logErr));
        }
        try {
          telegramBroadcast(props, article, story, post);
        } catch (notificationErr) {
          const message = String(notificationErr.message || notificationErr).slice(0, 400);
          Logger.log('TELEGRAM_BROADCAST_EXCEPTION ' + message);
          try {
            log('TELEGRAM_BROADCAST_ERROR',story.ft,story.title,story.link,article.title,article.category,
                post.ID || post.id || '',post.URL || post.link || '',imageId,message);
          } catch (_) {}
        }
        return;
      } catch (itemErr) {
        if (itemErr && itemErr.code === 'WP_POST_RESULT_UNCERTAIN') {
          log('WP_POST_RESULT_UNCERTAIN',item.ft,item.title,item.link,'','','','','',
            String(itemErr.message || itemErr).slice(0,500));
          break;
        }
        log('ITEM_ERROR',item.ft,item.title,item.link,'','','','','',
            String(itemErr.stack || itemErr).slice(0,1000));
      }
    }
    log('NO_POST','','','','','','','','','No candidate passed editorial validation');
  } catch (err) {
    log('ERROR','','','','','','','','',String(err.stack || err));
    throw err;
  } finally {
    lock.releaseLock();
    nextRun();
  }
}

function startAutoRun() {
  PropertiesService.getScriptProperties().setProperty('AUTO_RUN_ENABLED', 'true');
  nextRun();
  Logger.log('Automatic newsroom scheduling enabled.');
}
function stopAutoRun() {
  PropertiesService.getScriptProperties().setProperty('AUTO_RUN_ENABLED', 'false');
  ScriptApp.getProjectTriggers()
    .filter(function(t) { return t.getHandlerFunction() === 'runNewsPipeline'; })
    .forEach(function(t) { ScriptApp.deleteTrigger(t); });
  Logger.log('Automatic newsroom scheduling stopped and its triggers removed.');
}
function nextRun() {
  const enabled = PropertiesService.getScriptProperties().getProperty('AUTO_RUN_ENABLED') === 'true';
  ScriptApp.getProjectTriggers()
    .filter(function(t) { return t.getHandlerFunction() === 'runNewsPipeline'; })
    .forEach(function(t) { ScriptApp.deleteTrigger(t); });
  if (enabled) {
    ScriptApp.newTrigger('runNewsPipeline').timeBased().after(C.mins * 60000).create();
  }
}
function feedRequest(url) {
  return {
    url: url,
    method: 'get',
    muteHttpExceptions: true,
    followRedirects: true,
    headers: { 'User-Agent': 'Agyan360-Newsroom/1.0 (+https://agyan360.wordpress.com)' },
    timeoutSeconds: 12
  };
}

// Fetch the fixed RSS source list in parallel. This avoids serially waiting on
// 19 independent feeds; only transient HTTP 429/5xx responses get one retry.
function fetchFeedsBatch(feedConfigs) {
  const requests = feedConfigs.map(function(config) {
    return feedRequest(config[1]);
  });
  let responses;
  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (batchError) {
    // A single malformed/upstream feed can fail a whole fetchAll batch.
    // Isolate that failure so healthy feeds still get a chance.
    return feedConfigs.map(function(config) {
      try {
        return { config: config, items: feedWithRetry(config[1]), error: '' };
      } catch (err) {
        return { config: config, items: [], error: String(err.message || err) };
      }
    });
  }

  const results = new Array(feedConfigs.length);
  const retryIndexes = [];
  responses.forEach(function(response, index) {
    const code = response.getResponseCode();
    if (code === 429 || code >= 500) {
      retryIndexes.push(index);
      return;
    }
    try {
      results[index] = {
        config: feedConfigs[index],
        items: parseFeedResponse(response, feedConfigs[index][1]),
        error: ''
      };
    } catch (err) {
      results[index] = {
        config: feedConfigs[index],
        items: [],
        error: String(err.message || err)
      };
    }
  });

  if (retryIndexes.length) {
    Utilities.sleep(750);
    try {
      const retries = UrlFetchApp.fetchAll(retryIndexes.map(function(index) {
        return feedRequest(feedConfigs[index][1]);
      }));
      retries.forEach(function(response, retryPosition) {
        const index = retryIndexes[retryPosition];
        try {
          results[index] = {
            config: feedConfigs[index],
            items: parseFeedResponse(response, feedConfigs[index][1]),
            error: ''
          };
        } catch (err) {
          results[index] = {
            config: feedConfigs[index],
            items: [],
            error: String(err.message || err)
          };
        }
      });
    } catch (retryError) {
      retryIndexes.forEach(function(index) {
        results[index] = {
          config: feedConfigs[index],
          items: [],
          error: 'RSS retry batch failed: ' + String(retryError.message || retryError)
        };
      });
    }
  }

  return results.map(function(result, index) {
    return result || {
      config: feedConfigs[index],
      items: [],
      error: 'RSS response was not processed.'
    };
  });
}

function feedWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return feed(url);
    } catch (err) {
      lastError = err;
      if (attempt < 2) Utilities.sleep(750);
    }
  }
  throw lastError || new Error('RSS failed after retries: ' + url);
}

function feed(url) {
  return parseFeedResponse(UrlFetchApp.fetch(feedRequest(url)), url);
}

function parseFeedResponse(response, url) {
  const code = response.getResponseCode();
  if (code < 200 || code > 299) {
    throw Error('RSS HTTP ' + code + ' for ' + url);
  }
  const root = XmlService.parse(response.getContentText()).getRootElement();
  const items = [];
  const channel = root.getChild('channel');
  if (channel) {
    channel.getChildren('item').forEach(function(e) {
      const source = e.getChild('source');
      const sourceUrl = source && source.getAttribute('url') ? source.getAttribute('url').getValue() : '';
      items.push({
        title: txt(e, 'title'),
        link: txt(e, 'link'),
        id: txt(e, 'guid'),
        summary: clean(txt(e, 'description')),
        date: txt(e, 'pubDate'),
        author: clean(source ? source.getText() : (txt(e, 'author') || txt(e, 'creator'))),
        publisherUrl: sourceUrl || txt(e, 'link')
      });
    });
  } else {
    const ns = root.getNamespace();
    root.getChildren('entry', ns).forEach(function(e) {
      const linkEl = e.getChildren('link', ns).find(function(q) {
        return q.getAttribute('href');
      });
      const authorEl = e.getChild('author', ns);
      const authorName = authorEl ? txt(authorEl, 'name', ns) : '';
      const entryLink = linkEl ? linkEl.getAttribute('href').getValue() : '';
      items.push({
        title: txt(e, 'title', ns),
        link: entryLink,
        id: txt(e, 'id', ns),
        summary: clean(txt(e, 'summary', ns) || txt(e, 'content', ns)),
        date: txt(e, 'published', ns) || txt(e, 'updated', ns),
        author: clean(authorName || txt(e, 'author', ns)),
        publisherUrl: entryLink
      });
    });
  }
  return items.filter(function(x) { return x.title && (x.link || x.id); });
}

function publisherNameForFeed(feedCode) {
  const names = {
    AI_BACKUP_OPENAI: 'OpenAI',
    AI_BACKUP_GOOGLE: 'Google',
    AI_BACKUP_HF: 'Hugging Face',
    AI_RESEARCH_OPENAI: 'OpenAI',
    AI_RESEARCH_GOOGLE: 'Google AI',
    AI_RESEARCH_HF: 'Hugging Face',
    AI_DIRECT_VERGE: 'The Verge',
    AI_DIRECT_ARSTECH: 'Ars Technica',
    AI_DIRECT_TECHCRUNCH: 'TechCrunch',
    AI_DIRECT_BBC_TECH: 'BBC News Technology',
    AI_NEWS: 'Google News AI search',
    AI_TOOLS: 'Google News AI tools search',
    AI_WORK_PRO: 'Google News AI work search',
    AI_STUDENTS_KIDS: 'Google News AI education search',
    AI_HOME_FAMILY: 'Google News AI home and family search',
    AI_SENIORS_ACCESS: 'Google News AI accessibility search',
    AI_BUSINESS: 'Google News AI business search',
    AI_CREATORS: 'Google News AI creators search',
    AI_HEALTH_CARE: 'Google News AI healthcare search',
    AI_PRIVACY_SAFETY: 'Google News AI safety search',
    AI_AGENTS_AUTOMATION: 'Google News AI agents search',
    ENTERTAINMENT_VARIETY: 'Variety',
    ENTERTAINMENT_THR: 'The Hollywood Reporter',
    GAMING_PCGAMER: 'PC Gamer',
    GAMING_IGN: 'IGN'
  };
  return names[feedCode] || '';
}

function editorialAgeHours_(item) {
  const rawDate = String(item && (item.date || item.published || item.pubDate) || '').trim();
  if (!rawDate) return null;
  const timestamp = Date.parse(rawDate);
  if (!Number.isFinite(timestamp)) return null;
  return (Date.now() - timestamp) / 3600000;
}

function editorialFreshnessReason_(item) {
  const age = editorialAgeHours_(item);
  if (age === null) return 'publication date missing or unreadable; freshness cannot be verified';
  if (age < -6) return 'RSS publication date is more than 6 hours in the future';
  if (age > EDITORIAL_MAX_AGE_HOURS) return 'older than the 48-hour editorial window';
  return '';
}

function editorialSourceScore_(item) {
  const url = String(item && (item.publisherUrl || item.link) || '');
  const hostMatch = url.match(/^https?:\/\/([^\/?#]+)/i);
  const host = hostMatch ? hostMatch[1].toLowerCase().replace(/^www\./, '').split(':')[0] : '';
  if (/(^|\.)(openai\.com|anthropic\.com|deepmind\.google|blog\.google|ai\.google|nvidia\.com|microsoft\.com|huggingface\.co|arxiv\.org|nature\.com|science\.org|nist\.gov|europa\.eu)$/.test(host)) return 20;
  if (/(^|\.)(reuters\.com|apnews\.com|bbc\.com|bbc\.co\.uk|bloomberg\.com|cnbc\.com|ft\.com|wsj\.com|techcrunch\.com|theverge\.com|arstechnica\.com|technologyreview\.com|wired\.com|axios\.com|theinformation\.com)$/.test(host)) return 14;
  const publisher = String(item && item.author || '');
  if (/Reuters|Associated Press|BBC|Bloomberg|CNBC|Financial Times|Wall Street Journal|TechCrunch|The Verge|Ars Technica|MIT Technology Review|Wired/i.test(publisher)) return 14;
  if (publisher.length >= 2) return 5;
  return 0;
}

function sourceEligibilityReason(item) {
  const title = clean(item.title || '');
  const summary = clean(item.summary || '');
  const publisher = clean(item.author || '');
  const publisherUrl = String(item.publisherUrl || item.link || '').trim();
  const text = title + ' ' + summary;

  if (title.length < 25) return 'headline too short or vague';
  if (publisher.length < 2) return 'publisher name missing';
  const freshnessProblem = editorialFreshnessReason_(item);
  if (freshnessProblem) return freshnessProblem;
  if (!AI_RELEVANCE_TERMS.test(text)) return 'no clear AI relevance in headline or RSS summary';
  if (AI_LOW_VALUE_TERMS.some(function(pattern) { return pattern.test(title); })) return 'clickbait, rumor, listicle or low-value headline';
  if (/\bviral\b/i.test(title) && !/deepfake|scam|misinformation|safety|security|fraud|election/i.test(text)) return 'viral gimmick without clear public-interest relevance';
  const score = editorialPriority_(item);
  const age = editorialAgeHours_(item);
  if (age > EDITORIAL_PRIMARY_AGE_HOURS && score < 90) {
    return '24–48-hour reserve window: story does not meet the higher importance threshold';
  }
  if (score < EDITORIAL_MIN_SCORE) return 'editorial score below minimum (' + score + '/' + EDITORIAL_MIN_SCORE + ')';

  const hostMatch = publisherUrl.match(/^https?:\/\/([^\/?#]+)/i);
  if (!hostMatch) return 'publisher/article URL missing';
  const host = hostMatch[1].toLowerCase().replace(/^www\./, '').split(':')[0];
  const socialHosts = ['facebook.com','youtube.com','youtu.be','instagram.com','tiktok.com','x.com','twitter.com','reddit.com','linkedin.com'];
  const isSocialHost = socialHosts.some(function(domain) {
    return host === domain || host.endsWith('.' + domain);
  });
  const socialPublisher = /(facebook|youtube|instagram|tiktok|reddit|linkedin|twitter)/i.test(publisher);
  if (isSocialHost || socialPublisher) return 'social media is not an article source';
  return '';
}

function isEligibleStory(item) {
  return sourceEligibilityReason(item) === '';
}

const AI_RELEVANCE_TERMS = /\bai\b|\b(artificial intelligence|generative ai|machine learning|deep learning|large language model|llm|ai agent|agentic ai|ai model|ai system|ai tool|ai research|ai safety|ai regulation|ai chip|ai assistant)\b|\b(openai|anthropic|claude|chatgpt|gpt[- ]?\d|gemini|deepmind|mistral|perplexity|hugging face|stability ai|midjourney|cohere|xai)\b/i;
const AI_RELEVANCE_TITLE_TERMS = /\b(ai|artificial intelligence|machine learning|llm|gpt|claude|chatgpt|gemini|anthropic|openai|deepmind|mistral|perplexity|hugging face|xai|nvidia ai)\b/i;
const AI_EVENT_TERMS = /\b(announc(?:es|ed|ing)?|launch(?:es|ed)?|release(?:s|d)?|unveil(?:s|ed)?|introduc(?:es|ed)|ship(?:s|ped)|roll(?:s)? out|debut(?:s|ed)?|open[- ]?sources?|deploy(?:s|ed|ment)|acquir(?:es|ed)|fund(?:ing|ed)|rais(?:es|ed)|invest(?:s|ed|ment)|restrict(?:s|ed|ions?)|ban(?:s|ned)?|regulat(?:es|ed|ion)|polic(?:y|ies)|warn(?:s|ed|ing)|forecast|predict(?:s|ed|ion)?|project(?:s|ed|ion)?|revenue|profit|valuation|benchmark|breakthrough|vulnerabilit(?:y|ies)|breach|outage|shutdown|shut down|investigation|settlement|partnership|integrat(?:es|ed|ion)|pilot|trial|study|research|paper|findings|report)\b/i;
const AI_IMPACT_TERMS = /\b(safety|security|privacy|copyright|regulation|law|policy|jobs?|workforce|layoffs?|revenue|business|enterprise|education|students?|teachers?|healthcare|medical|accessibility|small business|developers?|productivity|energy|semiconductor|data cent(?:er|re)|national security|election|misinformation|deepfake|real[- ]world deployment|customers?|users?)\b/i;
const AI_EVIDENCE_TERMS = /\b(research|study|paper|benchmark|evaluation|trial|test results|data|survey|report|official|announced|filing|court|government|regulator|published|peer[- ]reviewed)\b/i;
const AI_LOW_VALUE_TERMS = [/celebrity|influencer|meme|funny|prank|rumou?r|leak|unverified|click here|you won't believe|shocking|top\s+\d+\s+prompts|prompt of the day|free wallpaper|horoscope|daily horoscope|astrology/i];
const AI_NOVELTY_HOOK_TERMS = /\b(virtual wedding|ai wedding|ai romance|ai girlfriend|ai boyfriend|married an ai|dating an ai|ai falls in love|viral stunt|internet sensation)\b/i;
const EDITORIAL_MIN_SCORE = 70;
const EDITORIAL_MAX_AGE_HOURS = 48;
const EDITORIAL_PRIMARY_AGE_HOURS = 24;

function editorialAngle_(item) {
 const text=(String(item.ft||'')+' '+String(item.title||'')+' '+String(item.summary||'')+' '+String(item.author||'')).toLowerCase();
 if(/kids|child|student|school|education|learning|tutor|teacher/.test(text))return 'students_kids';
 if(/home|household|family|meal|personal organization|housewiv/.test(text))return 'home_family';
 if(/older adult|elderly|senior|accessibility|assistive|voice assistant/.test(text))return 'seniors_accessibility';
 if(/small business|sme|customer service|business|workforce|jobs/.test(text))return 'business_work';
 if(/professional|office|developer|coding|workflow|productivity|teacher/.test(text))return 'work_professionals';
 if(/creator|design|video|writing|content creation/.test(text))return 'creators';
 if(/health|medical|patient|care/.test(text))return 'health_access';
 if(/privacy|security|scam|deepfake|safety|regulation|policy/.test(text))return 'safety_policy';
 if(/agent|automation|computer use/.test(text))return 'agents_automation';
 if(/tool|app|software|product/.test(text))return 'tools_product';
 if(/research|study|benchmark|model|release|launch/.test(text))return 'research_models';
 return 'general_ai';
}
function editorialPriority_(item) {
  const title = String(item && item.title || '');
  const summary = String(item && item.summary || '');
  const text = title + ' ' + summary;
  if (AI_LOW_VALUE_TERMS.some(function(pattern) { return pattern.test(title); })) return 0;

  let score = 0;
  if (AI_RELEVANCE_TITLE_TERMS.test(title)) score += 22;
  else if (AI_RELEVANCE_TERMS.test(text)) score += 10;

  if (AI_EVENT_TERMS.test(title)) score += 25;
  else if (AI_EVENT_TERMS.test(summary)) score += 16;

  if (AI_IMPACT_TERMS.test(text)) score += 18;
  if (AI_EVIDENCE_TERMS.test(text)) score += 12;
  score += editorialSourceScore_(item);

  if (/^AI_RESEARCH_|^AI_DIRECT_/.test(String(item && item.ft || ''))) score += 4;
  if (summary.length >= 250) score += 5;

  const age = editorialAgeHours_(item);
  if (age !== null && age >= -6 && age <= EDITORIAL_PRIMARY_AGE_HOURS) score += 20;
  else if (age !== null && age <= EDITORIAL_MAX_AGE_HOURS) score += 8;

  if (AI_NOVELTY_HOOK_TERMS.test(title)) {
    const technicalIncident = /agent|autonomous|permission|security|safety|misconfigur|unauthori[sz]ed|internet access|unexpected behavior|out[- ]of[- ]scope/i.test(text);
    score -= technicalIncident ? 15 : 35;
  }
  if (/\b(top|best)\s+\d+\b|\broundup\b|\bweekly digest\b/i.test(title)) score -= 20;
  return score;
}

function dailyAngleCounts_() {
 const props=PropertiesService.getScriptProperties();
 const today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
 try{const data=JSON.parse(props.getProperty('AI_DAILY_ANGLE_COUNTS')||'{}');return data.date===today&&data.counts?data.counts:{};}catch(_){return {};}
}
function editorialCompany_(item) {
  const text = String((item && item.title || '') + ' ' + (item && item.summary || '') + ' ' + (item && item.author || '')).toLowerCase();
  const companies = [
    ['anthropic', /\banthropic\b|\bclaude\b/],
    ['openai', /\bopenai\b|\bchatgpt\b|\bgpt[- ]?\d/],
    ['google', /\bgoogle\b|\bdeepmind\b|\bgemini\b/],
    ['microsoft', /\bmicrosoft\b|\bcopilot\b/],
    ['nvidia', /\bnvidia\b/],
    ['meta', /\bmeta\b|\blLaMA\b/i],
    ['xai', /\bxai\b|\bgrok\b/],
    ['mistral', /\bmistral\b/],
    ['perplexity', /\bperplexity\b/],
    ['huggingface', /\bhugging face\b/]
  ];
  for (let i = 0; i < companies.length; i++) {
    if (companies[i][1].test(text)) return companies[i][0];
  }
  return '';
}

function editorialDiversityBonus_(item) {
  const counts = dailyAngleCounts_();
  const angle = editorialAngle_(item);
  const angleBonus = Math.max(-24, 12 - (Number(counts[angle] || 0) * 12));
  const company = editorialCompany_(item);
  const companyCount = company ? Number(counts['company_' + company] || 0) : 0;
  const companyBonus = !company ? 0 : (companyCount === 0 ? 8 : (companyCount === 1 ? -4 : -16));
  return angleBonus + companyBonus;
}

function dailyPublishedTotal_() {
 const props=PropertiesService.getScriptProperties();
 const today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
 try { const data=JSON.parse(props.getProperty('AI_DAILY_ANGLE_COUNTS')||'{}'); return data.date===today?Number(data.total||0):0; }
 catch (_) { return 0; }
}
function recordPublishedAngle_(item,article) {
  const props=PropertiesService.getScriptProperties();
  const today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
  let raw={}; try{raw=JSON.parse(props.getProperty('AI_DAILY_ANGLE_COUNTS')||'{}');}catch(_){}
  const data=dailyAngleCounts_();
  const angleMap={AI_NEWS:'general_ai',AI_TOOLS:'tools_product',AI_FOR_WORK:'work_professionals',AI_FOR_STUDENTS_AND_KIDS:'students_kids',AI_FOR_HOME_AND_FAMILY:'home_family',AI_FOR_HOMEMAKERS:'home_family',AI_FOR_OLDER_ADULTS:'seniors_accessibility',AI_FOR_SMALL_BUSINESS:'business_work',AI_FOR_CREATORS:'creators',AI_FOR_HEALTH_ACCESS:'health_access',AI_SAFETY_AND_PRIVACY:'safety_policy',AI_AGENTS_AND_AUTOMATION:'agents_automation',AI_RESEARCH_AND_MODELS:'research_models'};
  const angle=angleMap[String(article.editorial_angle||'').toUpperCase()]||editorialAngle_(item);
  data[angle]=Number(data[angle]||0)+1;
  const company=editorialCompany_(item);
  if(company)data['company_'+company]=Number(data['company_'+company]||0)+1;
  const total=(raw.date===today?Number(raw.total||0):0)+1;
  props.setProperty('AI_DAILY_ANGLE_COUNTS',JSON.stringify({date:today,counts:data,total:total}));
}

function sortCandidates_(items) {
  return items.sort(function(a,b) {
    const scoreA = editorialPriority_(a) + editorialDiversityBonus_(a);
    const scoreB = editorialPriority_(b) + editorialDiversityBonus_(b);
    if (scoreA !== scoreB) return scoreB - scoreA;
    const parsedA = Date.parse(a.date || ''), parsedB = Date.parse(b.date || '');
    const dateA = Number.isFinite(parsedA) ? parsedA : 0;
    const dateB = Number.isFinite(parsedB) ? parsedB : 0;
    if (dateA !== dateB) return dateB - dateA;
    return (googleNewsArticleId(a.link) ? 1 : 0) - (googleNewsArticleId(b.link) ? 1 : 0);
  });
}

function googleNewsCooldownActive() {
  const until = Number(PropertiesService.getScriptProperties()
    .getProperty('GOOGLE_NEWS_COOLDOWN_UNTIL') || 0);
  return until > Date.now();
}

function setGoogleNewsCooldown(minutes) {
  const duration = Math.max(5, Number(minutes) || 30);
  const until = Date.now() + duration * 60 * 1000;
  PropertiesService.getScriptProperties()
    .setProperty('GOOGLE_NEWS_COOLDOWN_UNTIL', String(until));
}

function clearGoogleNewsCooldown() {
  PropertiesService.getScriptProperties().deleteProperty('GOOGLE_NEWS_COOLDOWN_UNTIL');
}

function googleNewsArticleId(url) {
  const match = String(url || '').match(/^https?:\/\/news\.google\.com\/(?:rss\/)?articles\/([\w-]+)/i);
  return match ? match[1] : '';
}

function resolveGoogleNewsArticleUrl(url) {
  const id = googleNewsArticleId(url);
  if (!id) return url;

  const googlePageUrl = 'https://news.google.com/rss/articles/' + id;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  const pageResponse = UrlFetchApp.fetch(googlePageUrl, {
    method: 'get',
    followRedirects: true,
    headers: headers,
    muteHttpExceptions: true,
    timeoutSeconds: 18
  });
  if (pageResponse.getResponseCode() === 429) {
    setGoogleNewsCooldown(30);
    throw Error('Google News resolver HTTP 429; resolver paused for 30 minutes.');
  }
  if (pageResponse.getResponseCode() < 200 || pageResponse.getResponseCode() > 299) {
    throw Error('Google News resolver page HTTP ' + pageResponse.getResponseCode());
  }

  const pageHtml = pageResponse.getContentText();
  const signature = pageHtml.match(/data-n-a-sg=["']([^"']+)["']/i);
  const timestamp = pageHtml.match(/data-n-a-ts=["']([^"']+)["']/i);
  if (!signature || !timestamp) {
    throw Error('Google News resolver signature missing (Google may have rate-limited or changed its page).');
  }

  const inner = JSON.stringify([
    'garturlreq',
    [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1],
      'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
    id,
    Number(timestamp[1]),
    signature[1]
  ]);
  const outer = JSON.stringify([[['Fbv4je', inner, null, 'generic']]]);
  const batchResponse = UrlFetchApp.fetch(
    'https://news.google.com/_/DotsSplashUi/data/batchexecute',
    {
      method: 'post',
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
      headers: Object.assign({}, headers, {
        Referer: googlePageUrl,
        Origin: 'https://news.google.com'
      }),
      payload: 'f.req=' + encodeURIComponent(outer),
      muteHttpExceptions: true,
      timeoutSeconds: 18
    }
  );
  if (batchResponse.getResponseCode() === 429) {
    setGoogleNewsCooldown(30);
    throw Error('Google News resolver HTTP 429; resolver paused for 30 minutes.');
  }
  if (batchResponse.getResponseCode() < 200 || batchResponse.getResponseCode() > 299) {
    throw Error('Google News URL resolution HTTP ' + batchResponse.getResponseCode());
  }

  const lines = batchResponse.getContentText().split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('[[') !== 0) continue;
    let rows;
    try { rows = JSON.parse(lines[i]); } catch (_) { continue; }
    for (let j = 0; j < rows.length; j++) {
      if (rows[j][1] !== 'Fbv4je' || typeof rows[j][2] !== 'string') continue;
      try {
        const result = JSON.parse(rows[j][2]);
        const resolvedUrl = result && result[1];
        if (typeof resolvedUrl === 'string' && /^https?:\/\//i.test(resolvedUrl)) {
          return resolvedUrl;
        }
      } catch (_) {}
    }
  }
  throw Error('Google News did not return the original publisher URL.');
}

function decodeHtmlText(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, function(_, hex) {
      return String.fromCodePoint(parseInt(hex, 16));
    })
    .replace(/&#(\d+);/g, function(_, number) {
      return String.fromCodePoint(Number(number));
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function plainTextFromHtml(value) {
  return decodeHtmlText(String(value || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\r\f]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectArticleJsonLd(node, best) {
  if (!node) return;
  if (Array.isArray(node)) {
    node.forEach(function(child) { collectArticleJsonLd(child, best); });
    return;
  }
  if (typeof node !== 'object') return;

  if (typeof node.articleBody === 'string') {
    const bodyText = plainTextFromHtml(node.articleBody);
    if (bodyText.length > best.text.length) {
      best.text = bodyText;
      best.title = String(node.headline || node.name || best.title || '');
      best.date = String(node.datePublished || node.dateCreated || best.date || '');
      if (node.author) {
        if (typeof node.author === 'string') best.byline = node.author;
        else if (Array.isArray(node.author)) {
          best.byline = node.author.map(function(author) {
            return typeof author === 'string' ? author : (author.name || '');
          }).filter(Boolean).join(', ');
        } else best.byline = node.author.name || best.byline || '';
      }
    }
  }
  Object.keys(node).forEach(function(key) {
    if (key !== 'articleBody' && node[key] && typeof node[key] === 'object') {
      collectArticleJsonLd(node[key], best);
    }
  });
}

function extractPublisherArticle(html) {
  const best = { text: '', title: '', byline: '', date: '' };
  const scripts = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  scripts.forEach(function(script) {
    const openingEnd = script.indexOf('>');
    const closingStart = script.toLowerCase().lastIndexOf('</script>');
    if (openingEnd < 0 || closingStart < 0) return;
    const body = script.slice(openingEnd + 1, closingStart).trim();
    try {
      collectArticleJsonLd(JSON.parse(body), best);
    } catch (_) {}
  });

  if (best.text.length < 700) {
    const articleMatch = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/i);
    const mainMatch = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/i);
    const candidate = plainTextFromHtml(
      articleMatch ? articleMatch[0] : (mainMatch ? mainMatch[0] : '')
    );
    if (candidate.length > best.text.length) best.text = candidate;
  }

  if (!best.title) {
    const ogTitle = html.match(/<meta\b[^>]*(?:property|name)=["']og:title["'][^>]*content=["']([^"']+)["'][^>]*>/i);
    const pageTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titleMatch = ogTitle || pageTitle;
    if (titleMatch) best.title = plainTextFromHtml(titleMatch[1]);
  }
  return best;
}

function publisherHost(url) {
  const match = String(url || '').match(/^https?:\/\/([^\/?#]+)/i);
  return match ? match[1].toLowerCase().replace(/^www\./, '').split(':')[0] : '';
}

function fetchPublisherArticle(item) {
  const googleNewsUrl = item.link;
  try {
    if (googleNewsArticleId(googleNewsUrl) && googleNewsCooldownActive()) {
      log('ARTICLE_FETCH_SKIP', item.ft, item.title, googleNewsUrl, '', '', '', '', '',
        'Google News resolver is on cooldown; direct publisher feeds remain enabled.');
      return null;
    }
    const publisherArticleUrl = resolveGoogleNewsArticleUrl(googleNewsUrl);
    if (googleNewsArticleId(googleNewsUrl)) clearGoogleNewsCooldown();
    const host = publisherHost(publisherArticleUrl);
    if (!host) throw Error('Resolved publisher URL is invalid.');
    const blockedHosts = [
      'facebook.com', 'youtube.com', 'youtu.be', 'instagram.com',
      'tiktok.com', 'x.com', 'twitter.com', 'reddit.com', 'linkedin.com'
    ];
    if (blockedHosts.some(function(domain) { return host === domain || host.endsWith('.' + domain); })) {
      throw Error('Resolved destination is a social-media page, not a publisher article.');
    }

    const response = UrlFetchApp.fetch(publisherArticleUrl, {
      method: 'get',
      followRedirects: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Agyan360-Newsroom/1.0)',
        'Accept-Language': 'en-IN,en;q=0.9'
      },
      muteHttpExceptions: true,
      timeoutSeconds: 15
    });
    if (response.getResponseCode() < 200 || response.getResponseCode() > 299) {
      throw Error('Publisher page HTTP ' + response.getResponseCode());
    }
    const html = response.getContentText();
    if (!/<html\b|<article\b|<main\b/i.test(html)) {
      throw Error('Publisher URL did not return an HTML article page.');
    }
    const extracted = extractPublisherArticle(html);
    if (!extracted.text || extracted.text.length < 700) {
      throw Error('Publisher page text too short (' + (extracted.text || '').length + '/700 chars). May be paywalled, blocked, or RSS-only.');
    }

    const story = Object.assign({}, item, {
      googleNewsUrl: googleNewsUrl,
      link: publisherArticleUrl,
      publisherArticleUrl: publisherArticleUrl,
      publisherArticleTitle: extracted.title,
      publisherArticleByline: extracted.byline,
      publisherArticleDate: extracted.date,
      publisherArticleText: extracted.text.slice(0, 16000)
    });
    log('ARTICLE_CONTENT_READY', story.ft, story.title, publisherArticleUrl, extracted.title || '',
      '', '', '', '', 'Google RSS URL: ' + googleNewsUrl +
      '; extracted ' + extracted.text.length + ' characters from publisher page.');
    return story;
  } catch (err) {
    log('ARTICLE_FETCH_REJECT', item.ft, item.title, googleNewsUrl, '', '', '', '', '',
      String(err.message || err).slice(0, 500));
    return null;
  }
}

function makeArticle(x, groqKey) {
  const prompt = [
    'आप अGyan360 के बहु-विषयक हिंदी न्यूज़रूम के senior Hindi editor हैं। Publisher की मूल article page से निकाला गया source text आपका प्राथमिक evidence है। उसी के आधार पर मौलिक, स्पष्ट और तथ्यपरक हिंदी रिपोर्ट लिखें।',
    'मुख्य editorial mission: अGyan360 को AI Updates और AI के practical, informative उपयोगों का हिंदी प्रकाशन बनाएं। केवल स्पष्ट AI relevance और पाठक के लिए वास्तविक महत्व वाली खबरें चुनें।',
    'IMPORTANCE FILTER: बड़ी model/product release, verified capability change, research result, benchmark, safety/privacy/security, policy/regulation, business/workforce impact, credible real-world deployment, education/learning, accessibility/older adults, small business productivity या source-supported workflow को प्राथमिकता दें। मामूली feature tweak, celebrity/viral AI gimmick, rumor, listicle, PR-only claims, vague AI mentions और low-impact social posts reject करें।',
    'HEADLINE STANDARD: सनसनीखेज hook, meme, virtual wedding/romance angle या viral anecdote को मुख्य खबर न बनाएं। यदि उसके पीछे वास्तविक agent-safety, cybersecurity, policy या business घटना हो, तो उसी वास्तविक प्रभाव को headline और लेख का केंद्र बनाएं। Forecast को forecast, दावा को दावा और प्रयोग को प्रयोग ही लिखें; अनुमान को confirmed fact न बनाएं।',
    'AUDIENCE VARIETY: editorial_angle में source-supported angle चुनें: AI_NEWS, AI_TOOLS, AI_FOR_WORK, AI_FOR_STUDENTS_AND_KIDS, AI_FOR_HOME_AND_FAMILY, AI_FOR_HOMEMAKERS, AI_FOR_OLDER_ADULTS, AI_FOR_SMALL_BUSINESS, AI_FOR_CREATORS, AI_FOR_HEALTH_ACCESS, AI_SAFETY_AND_PRIVACY, AI_AGENTS_AND_AUTOMATION, AI_RESEARCH_AND_MODELS. हर article में बताएं कि update किस audience के लिए उपयोगी है और क्यों। Source किसी audience/use case को support न करे तो जबरन fit न करें।',
    'PRACTICAL ARTICLES: AI कैसे किसी के काम में मदद करता है, यह तभी explain करें जब source में वास्तविक product, capability, example या evidence दिया हो। बच्चों के safe learning, घर/परिवार/गृहिणियों के planning tasks, professionals के workflows, और senior citizens के voice/accessibility use cases के लिए अलग-अलग angles बनाएं। Unsupported tips या imaginary product claims न जोड़ें।',
    'विषय: AI news, AI tools, AI research, AI productivity, AI education, AI accessibility, AI safety, AI business, AI workflows और source-backed practical explainers। Non-AI general entertainment/gaming/product stories इस AI newsroom में reject करें।',
    'केवल ये categories चुनें: ' + C.cats.join(', '),
    'SOURCE QUALITY: अगर publisher page अधूरा, paywall, login page, generic homepage, असंबंधित या पर्याप्त विवरण के बिना हो तो reject=true करें।',
    'FACTUAL ACCURACY: केवल source text में मौजूद facts लिखें। कोई date, quote, statistic, price, specification, name, motive, promise, eyewitness detail या context न गढ़ें। अनिश्चित बात को confirmed fact न बनाएं।',
    'NUMERIC FACT CHECK: लेख में केवल वही अंक/संख्या/तारीख/प्रतिशत/राशि/माप लिखें जो publisher source text में स्पष्ट रूप से मौजूद हों। अपनी ओर से उदाहरण, क्रमांकित सूची, बिंदुओं की numbering, अनुमान, गणना, currency conversion या सामान्य numeric claims न जोड़ें। यदि किसी संख्या की पुष्टि न हो तो उसे पूरी तरह छोड़ दें। Hindi digits और English digits दोनों में source की ही संख्या रखें।',
    'ACTION-VERB ACCURACY: Source में जो action साफ लिखा है वही लिखें। “walked out to the anthem” का अर्थ राष्ट्रगान गाना नहीं है; “attended” का अर्थ “organised” नहीं; “helped open” का अर्थ “owned” नहीं। आस-पास के वाक्य से नया action या जिम्मेदारी न निकालें।',
    'QUOTES: Direct quote का अर्थ न बदलें। किसी के कथन को paraphrase कर सकते हैं, लेकिन उसे quotation marks में exact quote की तरह न दिखाएं। व्यंग्य/हास्य को तथ्यात्मक आरोप या कानूनी अपराध में न बदलें।',
    'CONTEXT AND COMPLETENESS: कहानी के सभी materially important चरण और उनका सही क्रम बनाए रखें। खासकर legal/official status, disputed claims, denials, investigations, corrections, relationships, marriage/divorce, final outcome और घटना के परिणाम न छोड़ें। यदि source बताता है कि कोई पद/खिताब केवल कागज़ पर था या आधिकारिक मान्यता संदिग्ध थी, तो यह caveat लेख में साफ रखें; केवल headline देखकर वास्तविक आधिकारिक पद न लिखें।',
    'CENTRAL STORY: यदि source में किसी व्यक्ति की यात्रा/प्रयोग का बाद का परिणाम, संबंधित व्यक्ति की प्रतिक्रिया, जांच/सरकारी प्रतिक्रिया या अंतिम resolution है तो उसे लेख में शामिल करें। स्रोत के अंत में मौजूद महत्वपूर्ण परिणामों को केवल इसलिए न छोड़ें कि लेख पहले ही लंबा हो गया है।',
    'LENGTH: पर्याप्त source text होने पर लगभग 350–550 हिंदी शब्दों की उपयोगी रिपोर्ट लिखें। छोटे स्रोत को कृत्रिम रूप से लंबा न करें। Generic filler, अनुमानित checklist या बिना evidence के सामान्य सलाह बिल्कुल न जोड़ें।',
    'Hard news neutral और non-sensational हो। Product/movie/game review में वास्तविक इस्तेमाल/देखने का झूठा दावा न करें; केवल उपलब्ध स्रोत विवरण के आधार पर analysis करें।',
    'मौलिक हिंदी लिखें; source की नकल या paragraph-by-paragraph literal translation न करें। Proper names, series titles और technical terms को सही रखें। Publisher का नाम और original article का clickable link दें।',
    'HTML में केवल h2,h3,p,ul,ol,li,strong,a tags प्रयोग करें। JSON keys: reject, rejection_reason, title, slug, category, editorial_angle, content_html, meta_description, source_name, source_url, tags, image_prompt.',
    'image_prompt English में 16:9 editorial illustration/product image concept हो; topic-accurate, no text/logo/watermark, no fake documentary scene, no real-person likeness, no graphic violence.',
    'Feed: ' + x.ft,
    'RSS headline: ' + x.title,
    'Publisher: ' + x.author,
    'Original article URL: ' + x.link,
    'Publisher article title: ' + (x.publisherArticleTitle || ''),
    'Publisher byline: ' + (x.publisherArticleByline || ''),
    'Publisher date: ' + (x.publisherArticleDate || ''),
    'RSS teaser (context only, not primary evidence): ' + (x.summary || ''),
    'EXTRACTED PUBLISHER ARTICLE TEXT:\n' + x.publisherArticleText
  ].join('\n\n');

  const props = PropertiesService.getScriptProperties();
  const geminiKey = props.getProperty('GEMINI_API_KEY') || '';
  const openRouterKey = props.getProperty('OPENROUTER_API_KEY') || '';
  const openRouterModel = props.getProperty('OPENROUTER_MODEL') || 'openrouter/free';
  const messages = [
    { role: 'system', content: 'Return valid JSON only. Use only the supplied publisher article text. Preserve material facts, chronology, qualifications and outcomes. Never invent facts or change the meaning of an action or quote. Reject insufficient source pages.' },
    { role: 'user', content: prompt }
  ];
  const providers = [
    {
      name: 'Groq',
      url: C.groq,
      key: groqKey,
      headers: { Authorization: 'Bearer ' + groqKey },
      body: {
        model: C.model,
        temperature: 0.1,
        max_tokens: 5000,
        response_format: { type: 'json_object' },
        messages: messages
      }
    },
    {
      name: 'Gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      key: geminiKey,
      headers: { 'x-goog-api-key': geminiKey },
      body: {
        systemInstruction: { parts: [{ text: 'Return valid JSON only. Use only supplied publisher article text. Preserve material facts, chronology, qualifications and outcomes. Never invent facts or change the meaning of an action or quote. Reject insufficient source pages.' }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 5000,
          responseMimeType: 'application/json'
        }
      }
    },
    {
      name: 'OpenRouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: openRouterKey,
      headers: {
        Authorization: 'Bearer ' + openRouterKey,
        'HTTP-Referer': 'https://agyan360.wordpress.com',
        'X-Title': 'Agyan360 Newsroom'
      },
      body: {
        model: openRouterModel,
        temperature: 0.1,
        max_tokens: 5000,
        response_format: { type: 'json_object' },
        messages: messages
      }
    }
  ];

  const errors = [];
  let editorialReject = null;
  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    if (!provider.key) continue;
    try {
      const response = fetchAiProviderWithRetry_(provider);
      const code = response.getResponseCode();
      const raw = response.getContentText();
      if (code < 200 || code > 299) {
        throw Error(provider.name + ' HTTP ' + code + ': ' + raw.slice(0, 300));
      }
      const data = JSON.parse(raw);
      let text = '';
      if (provider.name === 'Gemini') {
        text = (data.candidates && data.candidates[0] && data.candidates[0].content &&
          data.candidates[0].content.parts || []).map(function(part) {
            return part.text || '';
          }).join('');
      } else {
        text = data.choices && data.choices[0] && data.choices[0].message ?
          data.choices[0].message.content : '';
      }
      if (!text || typeof text !== 'string') throw Error(provider.name + ' returned an empty/non-text response.');
      text = text.replace(/^\s*\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}\s*$/, '').trim();
      const candidate = JSON.parse(text);
      if (candidate && candidate.reject === true) {
        editorialReject = candidate;
        const rejectionMessage = provider.name + ' rejected source: ' +
          String(candidate.rejection_reason || candidate.reason || 'insufficient publisher evidence');
        errors.push(rejectionMessage);
        Logger.log('AI_PROVIDER_REJECT ' + rejectionMessage);
        continue;
      }
      // Validate the complete candidate before accepting this provider.
      // A malformed or unsupported draft triggers the next provider instead of ending failover.
      check(candidate, x);
      return candidate;
    } catch (err) {
      const message = provider.name + ': ' + String(err.message || err);
      errors.push(message);
      Logger.log('AI_PROVIDER_FAILOVER ' + message);
    }
  }
  if (editorialReject) return editorialReject;
  const numberFailures = errors.filter(function(message) {
    return message.indexOf('FACT_CHECK_NUMERIC_MISMATCH:') !== -1;
  });
  if (numberFailures.length) {
    log('FACT_CHECK_REJECT', x.ft, x.title, x.link, '', '', '', '', '',
      numberFailures.join(' | ').slice(0, 1000));
  }
  throw Error('All AI text providers failed validation. ' + errors.join(' | '));
}

/**
 * Retry only temporary provider throttling/outages. Editorial validation failures
 * are not retried here; the next configured provider gets a chance instead.
 */
function fetchAiProviderWithRetry_(provider) {
  let lastResponse = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = UrlFetchApp.fetch(provider.url, {
      method: 'post',
      contentType: 'application/json',
      headers: Object.assign({ 'Content-Type': 'application/json' }, provider.headers || {}),
      payload: JSON.stringify(provider.body),
      muteHttpExceptions: true,
      timeoutSeconds: 25
    });
    const code = response.getResponseCode();
    if (code >= 200 && code <= 299) return response;
    lastResponse = response;
    if (code !== 429 && code !== 500 && code !== 502 && code !== 503 && code !== 504) {
      return response; // Let the caller report permanent/auth/configuration errors.
    }
    if (attempt < 2) {
      const body = response.getContentText() || '';
      const match = body.match(/try again in ([0-9]+(?:\\.[0-9]+)?)s/i);
      const suggestedSeconds = match ? Number(match[1]) : (code === 429 ? 8 : 5);
      const waitMs = Math.min(15000, Math.max(4000, Math.ceil(suggestedSeconds * 1000) + 1000));
      Logger.log('AI_PROVIDER_RETRY ' + provider.name + ' HTTP ' + code +
        '; waiting ' + waitMs + 'ms; attempt ' + (attempt + 2) + '/3');
      Utilities.sleep(waitMs);
    }
  }
  return lastResponse;
}

function asciiDigits_(value) {
  const hindiDigits = '०१२३४५६७८९';
  return String(value || '').replace(/[०-९]/g, function(digit) {
    return String(hindiDigits.indexOf(digit));
  });
}

function numericTokens_(value) {
  const matches = asciiDigits_(value).match(/(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d+)?/g) || [];
  return new Set(matches.map(function(token) {
    let normalized = token.replace(/,/g, '');
    if (normalized.indexOf('.') !== -1) {
      normalized = normalized.replace(/0+$/, '').replace(/\.$/, '');
    }
    return normalized;
  }));
}

function findUnsupportedNumericClaims_(article, item) {
  const sourceText = [
    item.title || '',
    item.publisherArticleTitle || '',
    item.publisherArticleDate || '',
    item.publisherArticleText || ''
  ].join(' ');
  const articleText = [
    article.title || '',
    article.slug || '',
    article.meta_description || '',
    plainTextFromHtml(article.content_html || '')
  ].join(' ');
  const sourceNumbers = numericTokens_(sourceText);
  const articleNumbers = numericTokens_(articleText);
  return Array.from(articleNumbers).filter(function(number) {
    return !sourceNumbers.has(number);
  });
}

function check(article, item) {
  ['title', 'slug', 'category', 'editorial_angle', 'content_html', 'meta_description', 'source_url', 'image_prompt']
    .forEach(function(key) {
      if (!article[key] || typeof article[key] !== 'string') throw Error('Missing ' + key);
    });
  if (!C.cats.includes(article.category)) throw Error('Invalid article category.');
  const allowedAngles=['AI_NEWS','AI_TOOLS','AI_FOR_WORK','AI_FOR_STUDENTS_AND_KIDS','AI_FOR_HOME_AND_FAMILY','AI_FOR_HOMEMAKERS','AI_FOR_OLDER_ADULTS','AI_FOR_SMALL_BUSINESS','AI_FOR_CREATORS','AI_FOR_HEALTH_ACCESS','AI_SAFETY_AND_PRIVACY','AI_AGENTS_AND_AUTOMATION','AI_RESEARCH_AND_MODELS'];
  if(!allowedAngles.includes(String(article.editorial_angle).toUpperCase()))throw Error('Invalid or missing editorial_angle.');
  if (article.source_url !== item.link || !/^https?:\/\//i.test(article.source_url)) {
    throw Error('Article source URL does not match the RSS item.');
  }
  const sourceProblem = sourceEligibilityReason(item);
  if (sourceProblem) {
    throw Error('Source evidence rejected: ' + sourceProblem);
  }
  if (!item.publisherArticleText || item.publisherArticleText.length < 700) {
    throw Error('Publisher article text is missing or too short.');
  }
  const unsupportedNumbers = findUnsupportedNumericClaims_(article, item);
  if (unsupportedNumbers.length) {
    throw Error('FACT_CHECK_NUMERIC_MISMATCH: Generated number(s) not found in publisher source: ' +
      unsupportedNumbers.join(', '));
  }
  if (article.content_html.length < 1200 || (article.content_html.match(/<p\b/gi) || []).length < 3) {
    throw Error('Article body is too short or lacks a useful paragraph structure.');
  }
  const allowedTags = new Set(['h2', 'h3', 'p', 'ul', 'ol', 'li', 'strong', 'a']);
  const allowedLinkAttributes = new Set(['href', 'rel', 'target', 'title']);
  const htmlTags = article.content_html.match(/<\/?[a-z][a-z0-9]*\b[^>]*>/gi) || [];
  htmlTags.forEach(function(tag) {
    const match = tag.match(/^<(\/?)\s*([a-z][a-z0-9]*)\b/i);
    const closing = Boolean(match && match[1]);
    const tagName = match ? match[2].toLowerCase() : '';
    if (!allowedTags.has(tagName)) {
      throw Error('Unsupported HTML element in generated article: ' + (tagName || 'unknown'));
    }
    const attrText = tag.replace(/^<\/?\s*[a-z][a-z0-9]*\b/i, '').replace(/>$/, '').trim();
    if (closing) {
      if (attrText) throw Error('Attributes are not allowed on closing HTML tags.');
      return;
    }
    if (tagName !== 'a') {
      if (attrText) throw Error('Attributes are not allowed on ' + tagName + ' elements.');
      return;
    }
    const attributes = [];
    const attributePattern = /([a-z][a-z0-9:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    const remainder = attrText.replace(attributePattern, function(full, name) {
      const key = String(name).toLowerCase();
      if (!allowedLinkAttributes.has(key)) {
        throw Error('Unsupported link attribute in generated article: ' + key);
      }
      if (attributes.indexOf(key) !== -1) {
        throw Error('Duplicate link attribute in generated article: ' + key);
      }
      attributes.push(key);
      return '';
    }).trim();
    if (remainder) throw Error('Malformed or unquoted link attribute in generated article.');
    if (attributes.indexOf('href') === -1) throw Error('Generated article link is missing href.');
  });
  const links = article.content_html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi);
  for (const link of links) {
    if (!/^https?:\/\//i.test(link[1].trim())) {
      throw Error('Generated article contains a non-HTTP(S) link.');
    }
  }
  if (!article.content_html.includes(item.link)) {
    article.content_html += '<p><strong>स्रोत:</strong> <a href="' +
      esc(item.link) + '" rel="nofollow noopener">' + esc(item.author) + '</a></p>';
  }
  if (article.meta_description.length > 180) {
    article.meta_description = article.meta_description.slice(0, 177).trim() + '…';
  }
}

const AI_GALLERY_ITEMS = [
 {key:'frontier-models',angle:'research_models',keywords:'model research benchmark lab compute',title:'AI Gallery — Frontier Models & Research',prompt:'Editorial symbolic illustration: a glowing abstract neural network brain, research lab glass panels and benchmark charts, no readable text. Modern blue violet palette, professional news illustration.'},
 {key:'multimodal-ai',angle:'research_models',keywords:'multimodal vision speech video image model',title:'AI Gallery — Multimodal AI',prompt:'Editorial symbolic illustration of AI understanding text, pictures, sound waves and video frames together, elegant connected icons and neural core, no readable text.'},
 {key:'ai-agents',angle:'agents_automation',keywords:'agent agents automation computer use workflow task',title:'AI Gallery — Agents & Automation',prompt:'Editorial illustration of an AI agent coordinating a digital workflow across browser, calendar, documents and tools, clean connected nodes, no text.'},
 {key:'developer-coding',angle:'work_professionals',keywords:'developer coding code software programmer debug',title:'AI Gallery — Coding & Developers',prompt:'Editorial illustration of a developer workspace with abstract code panels and AI pair-programming assistant represented by glowing geometric helper, no readable code or text.'},
 {key:'office-productivity',angle:'work_professionals',keywords:'office professional work productivity meeting email documents',title:'AI Gallery — Professional Productivity',prompt:'Editorial illustration of a professional desk with AI organizing email, documents, meeting notes and tasks, tasteful modern office, no text.'},
 {key:'small-business',angle:'business_work',keywords:'small business shop customer service retail sme',title:'AI Gallery — Small Business',prompt:'Editorial illustration of a small Indian shop owner using a tablet AI assistant for customer queries, inventory and sales insights, symbolic friendly scene, no text.'},
 {key:'school-teacher',angle:'students_kids',keywords:'teacher school classroom education lesson plan',title:'AI Gallery — Teachers & Classroom',prompt:'Editorial illustration of a teacher preparing a lesson with AI on laptop, classroom board with abstract icons, diverse students in background, no readable text.'},
 {key:'kids-learning',angle:'students_kids',keywords:'kids children safe learning tutor school student',title:'AI Gallery — Kids Safe Learning',prompt:'Bright child-friendly editorial illustration of children learning science with a friendly abstract AI tutor robot, books, stars and puzzle shapes, no text.'},
 {key:'study-planner',angle:'students_kids',keywords:'student homework study exam revision learning',title:'AI Gallery — Study & Homework',prompt:'Editorial illustration of a student study desk with books, notes, AI study planner represented by calendar and glowing assistant icon, no text.'},
 {key:'home-meal-planning',angle:'home_family',keywords:'home family homemaker housewife meal recipe kitchen cooking',title:'AI Gallery — Home & Meal Planning',prompt:'Warm editorial illustration of a woman at a home kitchen using a phone AI helper to organize recipes and grocery list, family meal ingredients, respectful everyday scene, no text.'},
 {key:'household-organization',angle:'home_family',keywords:'home household family chores calendar budget organization',title:'AI Gallery — Household Organization',prompt:'Editorial illustration of a home management scene with digital calendar, shopping list, household chores and family schedule organized by an abstract AI assistant, no text.'},
 {key:'senior-voice-helper',angle:'seniors_accessibility',keywords:'older adults elderly senior voice assistant reminder',title:'AI Gallery — Voice Help for Seniors',prompt:'Warm editorial illustration of an older adult comfortably using a smart voice assistant for reminders and communication at home, calm respectful mood, no text.'},
 {key:'accessibility-tools',angle:'seniors_accessibility',keywords:'accessibility assistive disability speech vision hearing inclusion',title:'AI Gallery — Accessibility & Inclusion',prompt:'Editorial illustration showing accessible technology: speech captions, screen reader sound waves, visual assistance and inclusive user interface symbols, no text.'},
 {key:'healthcare-workflow',angle:'health_access',keywords:'healthcare doctor clinic medical patient records workflow',title:'AI Gallery — Healthcare Workflow',prompt:'Professional editorial illustration of a clinician reviewing organized medical records with an AI administrative assistant, human clinician remains decision maker, no diagnosis, no text.'},
 {key:'agriculture',angle:'business_work',keywords:'agriculture farmer crop farm soil irrigation ai',title:'AI Gallery — AI in Agriculture',prompt:'Editorial illustration of an Indian farmer in a field using a phone with symbolic crop health, weather and irrigation AI insights, green landscape, no text.'},
 {key:'creator-video',angle:'creators',keywords:'creator video editing content creator animation camera',title:'AI Gallery — Video & Creators',prompt:'Editorial illustration of a video creator at editing workstation with abstract timeline, camera, sound and AI creative assistant icons, no text.'},
 {key:'writing-research',angle:'creators',keywords:'writer writing research summarize documents content',title:'AI Gallery — Writing & Research',prompt:'Editorial illustration of a writer researching documents with an AI assistant, connected notes, books and source references, warm desk, no text.'},
 {key:'deepfake-check',angle:'safety_policy',keywords:'deepfake fake video scam misinformation detection',title:'AI Gallery — Deepfake Awareness',prompt:'Editorial symbolic illustration of a video frame with a magnifying glass and digital authenticity shield detecting manipulated media, no real face, no text.'},
 {key:'privacy-security',angle:'safety_policy',keywords:'privacy data protection cybersecurity secure personal data',title:'AI Gallery — Privacy & Security',prompt:'Editorial illustration of personal data represented by glowing nodes protected behind a digital shield and lock, clean cyber security visual, no text.'},
 {key:'robotics',angle:'research_models',keywords:'robotics robot manufacturing industry automation factory',title:'AI Gallery — Robotics & Industry',prompt:'Editorial illustration of a friendly industrial robot arm working beside human engineers in a modern factory, collaboration and automation, no text.'},
 {key:'chips-compute',angle:'research_models',keywords:'AI chip semiconductor data center compute energy',title:'AI Gallery — Chips & Compute',prompt:'Editorial illustration of a glowing AI semiconductor chip connected to data center racks and energy efficient cooling, futuristic but realistic, no text.'},
 {key:'hindi-language',angle:'students_kids',keywords:'Hindi Indian language translation multilingual speech',title:'AI Gallery — Indian Languages & AI',prompt:'Editorial illustration of Indian language communication represented by speech bubbles in varied scripts without legible words, translation bridges and people connecting, no text.'},
 {key:'career-reskilling',angle:'business_work',keywords:'career jobs skills workforce reskilling training',title:'AI Gallery — Careers & Reskilling',prompt:'Editorial illustration of a person learning new digital skills with AI mentor, branching career pathways and laptop, hopeful professional scene, no text.'},
 {key:'shop-bookkeeping',angle:'business_work',keywords:'shop finance invoices bookkeeping accounts billing',title:'AI Gallery — Shop Bookkeeping',prompt:'Editorial illustration of a small shop desk with invoices, calculator and tablet AI assistant organizing simple bookkeeping, no readable figures or text.'},
 {key:'logistics-transport',angle:'agents_automation',keywords:'transport logistics delivery route supply chain',title:'AI Gallery — Logistics & Transport',prompt:'Editorial illustration of AI optimizing delivery routes, connected warehouse, truck and map pins in a clean logistics network, no text.'},
 {key:'science-discovery',angle:'research_models',keywords:'science scientific research discovery laboratory experiment',title:'AI Gallery — Science & Discovery',prompt:'Editorial illustration of scientists exploring molecular structures and scientific data with an AI research assistant, abstract lab environment, no text.'}
];
function galleryText_(media) {
  return [media.title,media.caption,media.description,media.alt].map(function(v) {
    return typeof v === 'string' ? v : (v && v.rendered ? v.rendered : '');
  }).join(' ').toLowerCase();
}
function recentGalleryIds_() {
  const props = PropertiesService.getScriptProperties();
  try { return JSON.parse(props.getProperty('AI_GALLERY_RECENT_IDS') || '[]').map(String); }
  catch (_) { return []; }
}
function makeGalleryImage(article, token) {
  const props = PropertiesService.getScriptProperties();
  const site = encodeURIComponent(props.getProperty('WP_SITE') || C.site);
  const response = UrlFetchApp.fetch(C.wp + site + '/media?number=100', {
    method:'get',headers:{Authorization:'Bearer '+token},muteHttpExceptions:true,timeoutSeconds:20
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() > 299) {
    throw Error('WordPress AI gallery fetch HTTP ' + response.getResponseCode() + ': ' + response.getContentText().slice(0,250));
  }
  const json = JSON.parse(response.getContentText());
  const media = Array.isArray(json.media) ? json.media : (Array.isArray(json) ? json : []);
  const gallery = media.filter(function(m) {
    return /AGYAN360_AI_GALLERY/i.test(galleryText_(m)) || /Agyan360 AI Gallery/i.test(galleryText_(m));
  });
  if (!gallery.length) throw Error('WordPress media library has no tagged Agyan360 AI Gallery images yet. Seed the 25-image gallery first.');
  const textToMatch = [article.title,article.meta_description,plainTextFromHtml(article.content_html),article.category,(article.tags||[]).join(' ')].join(' ').toLowerCase();
  const recent = new Set(recentGalleryIds_());
  const ranked = gallery.map(function(m) {
    const meta = galleryText_(m);
    let score = 0;
    const tokens = meta.match(/[a-z]{4,}|[ऀ-ॿ]{3,}/g) || [];
    tokens.forEach(function(word) {
      if (textToMatch.indexOf(word) >= 0) score += 3;
    });
    const item = AI_GALLERY_ITEMS.find(function(x) { return meta.indexOf(x.key) >= 0 || meta.indexOf(x.title.toLowerCase()) >= 0; });
    const angle = editorialAngle_({title:textToMatch,ft:article.category,summary:''});
    if (item && item.angle === angle) score += 20;
    if (item && /research_models|general_ai/.test(angle) && item.angle === 'research_models') score += 6;
    return {media:m,score:score,recent:recent.has(String(m.ID || m.id))};
  }).sort(function(a,b) {
    if (a.recent !== b.recent) return a.recent ? 1 : -1;
    if (a.score !== b.score) return b.score-a.score;
    return Number(a.media.ID || a.media.id)-Number(b.media.ID || b.media.id);
  });
  const chosen = ranked.find(function(x) { return !x.recent; }) || ranked[0];
  const id = Number(chosen.media.ID || chosen.media.id);
  if (!id) throw Error('Gallery media item has no WordPress media ID.');
  const used = recentGalleryIds_().concat([String(id)]).slice(-25);
  props.setProperty('AI_GALLERY_RECENT_IDS',JSON.stringify(used));
  log('IMAGE_GALLERY_FALLBACK_USED','','', '',article.title,article.category,id,'','',
    'Relevant WordPress AI gallery media selected; recent 18 IDs excluded where possible. Gallery candidates=' + gallery.length);
  return id;
}
function uploadGalleryImage_(item, generated, token) {
  const props = PropertiesService.getScriptProperties();
  const mime = generated.mimeType || 'image/png';
  const extension = mime === 'image/jpeg' ? 'jpg' : (mime === 'image/webp' ? 'webp' : 'png');
  const blob = Utilities.newBlob(Utilities.base64Decode(generated.imageBase64),mime,
    'agyan360-ai-gallery-' + item.key + '.' + extension);
  const site = encodeURIComponent(props.getProperty('WP_SITE') || C.site);
  const response = UrlFetchApp.fetch(C.wp + site + '/media/new', {
    method:'post',headers:{Authorization:'Bearer '+token},
    payload:{
      'media[]':blob,
      'attrs[0][title]':item.title,
      'attrs[0][caption]':'अGyan360 AI symbolic editorial image gallery — ' + item.angle,
      'attrs[0][description]':'AGYAN360_AI_GALLERY key=' + item.key + ' angle=' + item.angle + ' keywords=' + item.keywords,
      'attrs[0][alt]':item.title + '. Topic-relevant symbolic AI editorial illustration; not a documentary photograph.'
    },
    muteHttpExceptions:true,timeoutSeconds:25
  });
  if(response.getResponseCode()<200||response.getResponseCode()>299)throw Error('Gallery upload HTTP '+response.getResponseCode()+': '+response.getContentText().slice(0,250));
  const data=JSON.parse(response.getContentText());
  const media=(data.media&&data.media[0])||data;
  const id=Number(media.ID||media.id);
  if(!id)throw Error('Gallery upload response has no media ID for '+item.key);
  return id;
}
function seedAIGalleryBatch() {
  const props=PropertiesService.getScriptProperties();
  const token=credential_(props,'WP_ACCESS_TOKEN','WordPress');
  const api=(props.getProperty('AGYAN360_API_URL')||C.imageApi).replace(/\/$/,'');
  const automationToken=credential_(props,'AGYAN360_AUTOMATION_TOKEN','Agyan360 automation');
  let index=Number(props.getProperty('AI_GALLERY_SEED_INDEX')||'0');
  if(!Number.isFinite(index)||index<0||index>=AI_GALLERY_ITEMS.length)index=0;
  const stop=Math.min(index+C.galleryBatch,AI_GALLERY_ITEMS.length);
  const created=[];
  for(let i=index;i<stop;i++){
    const item=AI_GALLERY_ITEMS[i];
    const response=UrlFetchApp.fetch(api+'/api/generate-image',{
      method:'post',contentType:'application/json',headers:{'X-AGYAN360-TOKEN':automationToken},
      payload:JSON.stringify({prompt:'Create a distinct, polished 16:9 symbolic editorial illustration for an AI-informative Hindi news website. Topic: '+item.title+'. '+item.prompt+' Relevant but not a real event photo; no text, logo, watermark or real-person likeness. Distinct composition and color palette; professional publication quality.'}),
      muteHttpExceptions:true,timeoutSeconds:150
    });
    if(response.getResponseCode()!==200)throw Error('Gallery generation stopped at '+item.key+' (HTTP '+response.getResponseCode()+'). Already uploaded '+created.length+' images. '+response.getContentText().slice(0,300));
    const generated=JSON.parse(response.getContentText());
    if(!generated.imageBase64)throw Error('Gallery generation returned no image for '+item.key);
    const id=uploadGalleryImage_(item,generated,token);
    created.push({key:item.key,id:id});
    props.setProperty('AI_GALLERY_SEED_INDEX',String(i+1));
    log('AI_GALLERY_SEEDED','','','',item.title,item.angle,id,'','',
      'Generated unique symbolic image and saved to WordPress Media Library; key='+item.key);
  }
  const complete=stop>=AI_GALLERY_ITEMS.length;
  if(complete){
    props.setProperty('AI_GALLERY_SEED_INDEX',String(AI_GALLERY_ITEMS.length));
    props.setProperty('AI_GALLERY_SEED_COMPLETE','true');
    props.setProperty('AI_GALLERY_SEED_AUTORUN','false');
    clearGallerySeedTriggers_();
    Logger.log('AI GALLERY COMPLETE: all 25 distinct images generated and saved to WordPress Media Library.');
  } else if(props.getProperty('AI_GALLERY_SEED_AUTORUN')==='true') {
    clearGallerySeedTriggers_();
    ScriptApp.newTrigger('seedAIGalleryBatch').timeBased().after(120000).create();
    Logger.log('Gallery seed continuation scheduled in 2 minutes. Uploaded '+created.length+' in this batch; progress '+stop+'/25.');
  }
  Logger.log('AI gallery batch complete: '+created.length+' uploaded. Catalog=25. Progress='+stop+'/25');
  return created;
}
function clearGallerySeedTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if(trigger.getHandlerFunction()==='seedAIGalleryBatch')ScriptApp.deleteTrigger(trigger);
  });
}
function seedAIGalleryAll() {
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('AI_GALLERY_SEED_COMPLETE')==='true'){
    Logger.log('AI gallery already contains all 25 catalog images. No new images were generated.');
    return;
  }
  props.setProperty('AI_GALLERY_SEED_AUTORUN','true');
  clearGallerySeedTriggers_();
  Logger.log('Starting/resuming 25-image gallery seed in safe batches of 2, with a 2-minute pause between batches.');
  seedAIGalleryBatch();
}
function continueAIGallerySeed() {
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('AI_GALLERY_SEED_COMPLETE')==='true'){
    Logger.log('AI gallery already complete.');
    return;
  }
  props.setProperty('AI_GALLERY_SEED_AUTORUN','true');
  clearGallerySeedTriggers_();
  seedAIGalleryBatch();
}
function resetAIGallerySeedProgress() {
  const props=PropertiesService.getScriptProperties();
  props.setProperty('AI_GALLERY_SEED_INDEX','0');
  props.setProperty('AI_GALLERY_SEED_COMPLETE','false');
  props.setProperty('AI_GALLERY_SEED_AUTORUN','false');
  clearGallerySeedTriggers_();
  Logger.log('Seed progress reset only. Existing WordPress media items are NOT deleted; rerunning will create duplicates.');
}

function makeImage(article, token) {
  const props = PropertiesService.getScriptProperties();
  const api = (props.getProperty('AGYAN360_API_URL') || C.imageApi).replace(/\/$/, '');
  const automationToken = credential_(props, 'AGYAN360_AUTOMATION_TOKEN', 'Agyan360 automation');
  const response = UrlFetchApp.fetch(api + '/api/generate-image', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-AGYAN360-TOKEN': automationToken },
    payload: JSON.stringify({ prompt: article.image_prompt }),
    muteHttpExceptions: true,
    timeoutSeconds: 150
  });
  if (response.getResponseCode() !== 200) {
    throw Error('Image API ' + response.getResponseCode() + ': ' +
      response.getContentText().slice(0, 300));
  }
  const generated = JSON.parse(response.getContentText());
  const mime = generated.mimeType || 'image/png';
  if (!generated.imageBase64) throw Error('Image API returned no image data.');
  const extension = mime === 'image/jpeg' ? 'jpg' : (mime === 'image/webp' ? 'webp' : 'png');
  const blob = Utilities.newBlob(
    Utilities.base64Decode(generated.imageBase64),
    mime,
    'agyan360-' + Date.now() + '.' + extension
  );
  const mediaResponse = UrlFetchApp.fetch(
    C.wp + encodeURIComponent(props.getProperty('WP_SITE') || C.site) + '/media/new',
    {
      method: 'post',
      headers: { Authorization: 'Bearer ' + token },
      payload: { 'media[]': blob },
      muteHttpExceptions: true,
      timeoutSeconds: 20
    }
  );
  if (mediaResponse.getResponseCode() < 200 || mediaResponse.getResponseCode() > 299) {
    throw Error('WordPress media upload ' + mediaResponse.getResponseCode() + ': ' +
      mediaResponse.getContentText().slice(0, 300));
  }
  const mediaJson = JSON.parse(mediaResponse.getContentText());
  const media = (mediaJson.media && mediaJson.media[0]) || mediaJson;
  const mediaId = Number(media.ID || media.id);
  if (!mediaId) throw Error('WordPress media response did not include a media ID.');
  return mediaId;
}

/**
 * Repairs existing published posts that have no featured image.
 * Each run creates at most 3 original topic illustrations by default.
 * This updates only featured_image; it does not change post text or status.
 */
function repairMissingFeaturedImages(maxImages) {
  const props = PropertiesService.getScriptProperties();
  const token = credential_(props, 'WP_ACCESS_TOKEN', 'WordPress');
  const site = encodeURIComponent(props.getProperty('WP_SITE') || C.site);
  const limit = Math.max(1, Math.min(Number(maxImages) || 3, 5));
  let page = 1;
  let scanned = 0;
  let updated = 0;
  const failures = [];

  while (page <= 10 && updated < limit) {
    const listResponse = UrlFetchApp.fetch(C.wp + site + '/posts/?number=20&page=' + page + '&status=publish', {
      method: 'get',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
      timeoutSeconds: 20
    });
    if (listResponse.getResponseCode() < 200 || listResponse.getResponseCode() > 299) {
      throw Error('WordPress posts list HTTP ' + listResponse.getResponseCode() + ': ' +
        listResponse.getContentText().slice(0, 300));
    }
    const listData = JSON.parse(listResponse.getContentText());
    const posts = Array.isArray(listData.posts) ? listData.posts : [];
    if (!posts.length) break;

    for (let i = 0; i < posts.length && updated < limit; i++) {
      const post = posts[i];
      scanned++;
      if (String(post.featured_image || '').trim()) continue;
      const postId = Number(post.ID || post.id);
      if (!postId) continue;

      let title = plainTextFromHtml(post.title || 'AI and technology update').slice(0, 220);
      try {
        const excerpt = plainTextFromHtml(post.excerpt || post.content || '').slice(0, 650);
        const categoryNames = post.categories ? Object.keys(post.categories).map(function(key) {
          const category = post.categories[key];
          return typeof category === 'string' ? category : (category && category.name) || '';
        }).filter(Boolean) : [];
        const article = {
          title: title,
          meta_description: excerpt,
          content_html: post.content || '',
          category: categoryNames[0] || 'AI & Technology',
          tags: [],
          image_prompt: 'Create an original, polished 16:9 symbolic editorial illustration for this published Hindi technology article. Topic: ' +
            title + '. Context: ' + excerpt +
            '. Show the topic conceptually, not as a documentary image. Do not invent or depict real people, a specific unverified event, official logos, readable text or watermarks.'
        };
        const imageId = makeImage(article, token);
        const editResponse = UrlFetchApp.fetch(C.wp + site + '/posts/' + postId, {
          method: 'post',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + token },
          payload: JSON.stringify({ featured_image: Number(imageId) }),
          muteHttpExceptions: true,
          timeoutSeconds: 20
        });
        if (editResponse.getResponseCode() < 200 || editResponse.getResponseCode() > 299) {
          throw Error('WordPress post image update HTTP ' + editResponse.getResponseCode() + ': ' +
            editResponse.getContentText().slice(0, 250));
        }
        const editData = JSON.parse(editResponse.getContentText());
        if (editData.error) throw Error(JSON.stringify(editData.error));
        log('IMAGE_BACKFILL_APPLIED', '', '', '', title, article.category, imageId,
          editData.URL || editData.link || '', imageId,
          'Original topic illustration uploaded and attached to existing published post ID ' + postId + '.');
        updated++;
      } catch (err) {
        const message = 'Post ' + postId + ': ' + String(err.message || err).slice(0, 250);
        failures.push(message);
        log('IMAGE_BACKFILL_FAILED', '', '', '', title, 'AI & Technology', '', '', '', message);
      }
    }
    if (posts.length < 20) break;
    page++;
  }

  const summary = 'Scanned=' + scanned + '; images_attached=' + updated +
    '; failures=' + failures.length + '; max_per_run=' + limit;
  Logger.log('FEATURED IMAGE REPAIR: ' + summary);
  return { scanned: scanned, updated: updated, failures: failures, summary: summary };
}

// Podcast generation has been removed from the newsroom workflow by design.

function makePost(article, site, token, imageId) {
  const payload = {
    title: article.title,
    content: article.content_html,
    slug: article.slug,
    excerpt: article.meta_description,
    status: C.status,
    categories: article.category,
    tags: Array.isArray(article.tags) ? article.tags.join(',') : '',
    format: 'standard'
  };
  if (Number(imageId) > 0) payload.featured_image = Number(imageId);
  const response = UrlFetchApp.fetch(C.wp + encodeURIComponent(site) + '/posts/new', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
    timeoutSeconds: 20
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() > 299) {
    throw Error('WP post ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 500));
  }
  const data = JSON.parse(response.getContentText());
  if (data.error) throw Error(JSON.stringify(data.error));
  if (!Number(data.ID || data.id)) {
    const uncertain = Error('WordPress returned success without a post ID. A public post may have been created; verify the Posts dashboard before another run.');
    uncertain.code = 'WP_POST_RESULT_UNCERTAIN';
    throw uncertain;
  }
  if (String(data.status || '').toLowerCase() !== 'publish') {
    const uncertain = Error('WordPress returned a post ID but did not confirm status=publish. Verify the post in WordPress before another run; this run will not try another candidate.');
    uncertain.code = 'WP_POST_RESULT_UNCERTAIN';
    throw uncertain;
  }
  return data;
}

function testTelegramToken() {
  const token = credential_(PropertiesService.getScriptProperties(), 'TELEGRAM_BOT_TOKEN', 'Telegram bot');
  if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(token)) {
    throw new Error('TELEGRAM_BOT_TOKEN must be the raw BotFather token in numeric-id:secret format. Do not use the bot username, chat ID, API URL or ChatGPT connection token.');
  }
  if (/^https?:\/\//i.test(token) || token.indexOf(' ') !== -1 || token.toLowerCase().indexOf('bot') === 0) {
    throw new Error('Store only the raw BotFather token in TELEGRAM_BOT_TOKEN. Do not include bot, an API URL, quotes or spaces.');
  }
  const response = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getMe', {
    method: 'get',
    muteHttpExceptions: true,
    timeoutSeconds: 15
  });
  let result = {};
  try { result = JSON.parse(response.getContentText()); } catch (_) {}
  if (response.getResponseCode() !== 200 || !result.ok || !result.result) {
    const hint = response.getResponseCode() === 404 ?
      ' HTTP 404 usually means the bot token is invalid, revoked, or stored in the wrong format. Re-copy the raw token from BotFather.' : '';
    throw new Error('Telegram token test failed (HTTP ' + response.getResponseCode() + '): ' +
      String(result.description || 'getMe failed').slice(0, 250) + '.' + hint);
  }
  Logger.log('Telegram token is valid. Bot username: @' + String(result.result.username || 'unknown') +
    '. This test did not send a message.');
}

function telegramApiGet_(token, method, params) {
  const query = Object.keys(params || {}).map(function (key) {
    return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
  }).join('&');
  const response = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' + token + '/' + method + (query ? '?' + query : ''),
    { method: 'get', muteHttpExceptions: true, timeoutSeconds: 15 }
  );
  let result = {};
  try { result = JSON.parse(response.getContentText()); } catch (_) {}
  if (response.getResponseCode() !== 200 || !result.ok) {
    throw Error('Telegram ' + method + ' failed (HTTP ' + response.getResponseCode() + '): ' +
      String(result.description || 'Telegram API request failed').slice(0, 250));
  }
  return result.result;
}

function testTelegramBroadcast() {
  const props = PropertiesService.getScriptProperties();
  const token = credential_(props, 'TELEGRAM_BOT_TOKEN', 'Telegram bot');
  if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(token)) {
    throw Error('TELEGRAM_BOT_TOKEN must be the raw BotFather token in numeric-id:secret format.');
  }
  const channelId = (props.getProperty('TELEGRAM_CHANNEL_ID') || C.telegramChannel || '').trim();
  if (!/^@[A-Za-z0-9_]{5,}$/.test(channelId) && !/^-100\d+$/.test(channelId)) {
    throw Error('TELEGRAM_CHANNEL_ID must be a public channel @username or a private channel ID beginning -100. Do not use your personal chat ID or the bot username.');
  }
  const bot = telegramApiGet_(token, 'getMe', {});
  const chat = telegramApiGet_(token, 'getChat', { chat_id: channelId });
  if (chat.type !== 'channel') {
    throw Error('TELEGRAM_CHANNEL_ID resolved to a ' + String(chat.type || 'non-channel') + ', not a Telegram channel.');
  }
  const membership = telegramApiGet_(token, 'getChatMember', {
    chat_id: channelId,
    user_id: bot.id
  });
  const isOwner = membership.status === 'creator';
  const canPost = isOwner || (membership.status === 'administrator' && membership.can_post_messages === true);
  if (!canPost) {
    throw Error('The bot is not an administrator with channel posting permission. Add the bot to the channel as an admin and allow Post Messages, then run this test again.');
  }
  Logger.log('Telegram broadcast channel verified: ' + String(chat.title || channelId) +
    '. Bot @' + String(bot.username || 'unknown') + ' can post. No message was sent.');
}

function buildTelegramBroadcastMessage_(article, item, post) {
  const title = String(article.title || '').trim();
  const articleUrl = String(post.URL || post.link || '').trim();
  const sourceUrl = String(item.link || '').trim();
  if (!title || !/^https?:\/\//i.test(articleUrl) || !/^https?:\/\//i.test(sourceUrl)) {
    throw Error('Telegram broadcast requires a title, published WordPress URL and original source URL.');
  }
  const summary = String(article.meta_description || plainTextFromHtml(article.content_html || '')).trim().slice(0, 650);
  return '📰 <b>अGyan360 पर नई खबर</b>\n\n' +
    '<b>' + esc(title) + '</b>\n\n' +
    esc(summary) + '\n\n' +
    '📂 ' + esc(article.category || 'News') + '\n\n' +
    '🔗 <a href="' + esc(articleUrl) + '">पूरी खबर पढ़ें</a>\n' +
    '🧾 <a href="' + esc(sourceUrl) + '">मूल स्रोत</a>';
}

function telegramBroadcast(props, article, item, post) {
  const rawToken = props.getProperty('TELEGRAM_BOT_TOKEN');
  const channelId = (props.getProperty('TELEGRAM_CHANNEL_ID') || C.telegramChannel || '').trim();
  if (!rawToken || !channelId) {
    log('TELEGRAM_BROADCAST_SKIPPED',item.ft || '',item.title || '',item.link || '',
      article.title || '',article.category || '',post.ID || post.id || '',
      post.URL || post.link || '','',
      'Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID to enable public channel broadcasts.');
    return;
  }
  const token = credential_(props, 'TELEGRAM_BOT_TOKEN', 'Telegram bot');
  if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(token)) {
    throw Error('TELEGRAM_BOT_TOKEN format is invalid. Store the raw BotFather token from BotFather.');
  }
  if (!/^@[A-Za-z0-9_]{5,}$/.test(channelId) && !/^-100\d+$/.test(channelId)) {
    throw Error('TELEGRAM_CHANNEL_ID must be @channelusername or a private channel ID beginning -100.');
  }
  const message = buildTelegramBroadcastMessage_(article, item, post);
  const response = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: channelId,
      text: message,
      parse_mode: 'HTML',
      disable_web_page_preview: false
    }),
    muteHttpExceptions: true,
    timeoutSeconds: 15
  });
  let result = {};
  try { result = JSON.parse(response.getContentText()); } catch (_) {}
  if (response.getResponseCode() !== 200 || !result.ok) {
    throw Error('Telegram channel broadcast failed (HTTP ' + response.getResponseCode() + '): ' +
      String(result.description || 'sendMessage failed').slice(0, 300));
  }
  try {
    log('TELEGRAM_BROADCAST_SENT',item.ft || '',item.title || '',item.link || '',
      article.title || '',article.category || '',post.ID || post.id || '',
      post.URL || post.link || '', '',
      'Telegram channel message ID ' + String(result.result.message_id || 'sent'));
  } catch (logErr) {
    Logger.log('TELEGRAM_BROADCAST_LOG_ERROR ' + String(logErr.message || logErr));
  }
}

function logSheet(){let id=PropertiesService.getScriptProperties().getProperty('NEWS_LOG_SHEET_ID')||PropertiesService.getScriptProperties().getProperty('SHEET_ID'),ss=id?SpreadsheetApp.openById(id):SpreadsheetApp.getActiveSpreadsheet();if(!ss)throw Error('Set SHEET_ID or bind to Google Sheet');let s=ss.getSheetByName('Newsroom Log');if(!s)s=ss.insertSheet('Newsroom Log');if(!s.getLastRow())s.appendRow(H);return s;}
function log(st,f,t,u,a,c,id,link,img,n){logSheet().appendRow([new Date(),st,f,t,u,a,c,id,link,img,n]);}
function seenLinks(){
  const seen = new Set();
  logSheet().getDataRange().getValues().slice(1).forEach(function(row) {
    if (row[1] === 'PUBLISHED' || row[1] === 'DRAFT_CREATED') {
      if (row[4]) seen.add('url:' + norm(row[4]));
      if (row[3]) seen.add('title:' + norm(row[3]));
    }
  });
  const props = PropertiesService.getScriptProperties().getProperties();
  Object.keys(props).forEach(function(key) {
    if (key.indexOf('NEWS_SEEN_URL_') === 0) {
      seen.add('url:' + norm(props[key]));
    }
  });
  return seen;
}

function markSeen(k){
  if (k) PropertiesService.getScriptProperties().setProperty('NEWS_SEEN_URL_' + Utilities.base64EncodeWebSafe(k).slice(0,80), k);
}
function testWPToken() {
  const props = PropertiesService.getScriptProperties();
  const token = credential_(props, 'WP_ACCESS_TOKEN', 'WordPress');
  const site = String(props.getProperty('WP_SITE') || C.site).trim()
    .replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!site || /[\/?#\s]/.test(site)) throw new Error('WP_SITE must be a WordPress.com site address such as agyan360.wordpress.com, without https:// or a path.');
  const response = UrlFetchApp.fetch(
    C.wp + encodeURIComponent(site) + '/posts?number=1',
    {
      method: 'get',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
      timeoutSeconds: 15
    }
  );
  const code = response.getResponseCode();
  if (code !== 200) {
    let details = response.getContentText().slice(0, 300);
    let parsed = {};
    try { parsed = JSON.parse(response.getContentText()); } catch (_) {}
    if (parsed.error === 'invalid_token') {
      throw new Error('WordPress rejected WP_ACCESS_TOKEN as invalid. Obtain a fresh token only from https://agyan360-factcheck-api.onrender.com/auth/wp/start, then replace the Script Property WP_ACCESS_TOKEN with the callback page’s access_token. Do not use a ChatGPT connection token, Client ID, Client Secret or authorization code.');
    }
    throw new Error('WordPress posts-scope token check failed (HTTP ' + code + '): ' +
      String(parsed.message || parsed.error || details).slice(0, 300));
  }
  Logger.log('WordPress posts-scope access OK for ' + site +
    '. This check does not create or publish a post.');
}

function req(p,k){let v=p.getProperty(k);if(!v)throw Error('Missing Script Property '+k);return v;}
function credential_(p,k,label){
  let value = req(p,k).trim();
  if (/^Bearer\s+/i.test(value)) value = value.replace(/^Bearer\s+/i, '').trim();
  if ((value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') ||
      (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")) {
    value = value.slice(1, -1).trim();
  }
  if (!value || /\s/.test(value) || /^(https?:\/\/|<|\{|\[)/i.test(value) || /&(?:amp|lt|gt);/i.test(value)) {
    throw Error(label + ' credential is not in raw-token format. Remove URL/Bearer prefix, quotes, HTML entities and internal whitespace.');
  }
  return value;
}
function txt(e,n,ns){let c=ns?e.getChild(n,ns):e.getChild(n);return c?c.getText():'';}
function clean(s){return String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();}
function norm(s){return String(s||'').trim().replace(/[?#].*$/,'').replace(/\/$/,'').toLowerCase();}
function blocked(u){u=String(u||'').toLowerCase();return u.includes('indianexpress.com')||u.includes('timesofindia.indiatimes.com');}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}