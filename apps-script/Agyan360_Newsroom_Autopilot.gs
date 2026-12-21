// Agyan360 Newsroom automation (Google Apps Script; no n8n). RSS -> Groq original Hindi story -> Gemini image API -> WP post -> Sheets log -> Telegram.
// AI text failover order: Groq primary -> Gemini 3.8 Flash -> OpenRouter (set OPENROUTER_MODEL to a currently available free model). Providers without keys are skipped. Add Script Properties: GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, OPENROUTER_MODEL, WP_ACCESS_TOKEN, WP_SITE, SHEET_ID, AGYAN360_API_URL, AGYAN360_AUTOMATION_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID. Categories deliberately exclude National/International.
// Save this file in your actual Apps Script project, run setup(), authorize, then manually run runNewsPipeline() to test. GitHub commit alone doesn't deploy/activate.
const C={site:'agyan360.wordpress.com',wp:'https://public-api.wordpress.com/rest/v1.1/sites/',groq:'https://api.groq.com/openai/v1/chat/completions',model:'openai/gpt-oss-120b',imageApi:'https://agyan360-factcheck-api.onrender.com',mins:80,status:'draft',imageRequired:false,cats:['News','Technology','AI News','AI Tools','AI How-To','AI Tutorials','AI Hacks & Tips','AI Comparisons','AI Explainers','AI Research','AI Models & Releases','AI Agents','AI Automation','AI Business & Economy','AI Careers & Jobs','AI Education','AI Startups','AI Success Stories','AI Use Cases','AI Product Reviews','AI Events','Entertainment','Film & TV Reviews','Gaming','Game Reviews','Product Reviews','Consumer Tech Reviews','How-To Guides','Science & Explainers'],feeds:[['AI_NEWS','https://news.google.com/rss/search?q=(AI+tools+OR+ChatGPT+OR+Claude+OR+Gemini+OR+AI+agents+OR+AI+automation+OR+AI+jobs+OR+AI+skills+OR+prompt+engineering+OR+generative+AI+OR+AI+research+OR+AI+models+OR+AI+startups+OR+AI+business)&hl=en-IN&gl=IN&ceid=IN:en'],['AI_HOWTO','https://news.google.com/rss/search?q=(AI+how+to+OR+AI+tutorial+OR+AI+guide+OR+AI+workflow+OR+AI+productivity+tips)&hl=en-IN&gl=IN&ceid=IN:en'],['AI_TOOLS','https://news.google.com/rss/search?q=(new+AI+tool+OR+AI+tool+review+OR+AI+app+OR+AI+software+release)&hl=en-IN&gl=IN&ceid=IN:en'],['TECH_NEWS','https://news.google.com/rss/search?q=(technology+news+OR+science+technology+OR+consumer+technology)&hl=en-IN&gl=IN&ceid=IN:en'],['ENTERTAINMENT','https://news.google.com/rss/search?q=(film+review+OR+TV+series+review+OR+entertainment+news)&hl=en-IN&gl=IN&ceid=IN:en'],['GAMING','https://news.google.com/rss/search?q=(video+game+review+OR+gaming+news+OR+game+release)&hl=en-IN&gl=IN&ceid=IN:en'],['PRODUCT_REVIEWS','https://news.google.com/rss/search?q=(product+review+OR+smartphone+review+OR+gadget+review+OR+consumer+electronics+review)&hl=en-IN&gl=IN&ceid=IN:en'],['AI_CREATORS','https://www.youtube.com/feeds/videos.xml?channel_id=UClXAalunTPaX1YV185DWUeg'],['AI_BACKUP_OPENAI','https://openai.com/news/rss.xml'],['AI_BACKUP_GOOGLE','https://blog.google/technology/ai/rss/'],['AI_BACKUP_HF','https://huggingface.co/blog/feed.xml']]}
const H=['Time','Status','Feed','RSS Title','Source URL','Article','Category','WP ID','WP URL','Image ID','Notes'];
function setup(){let p=PropertiesService.getScriptProperties();if(!p.getProperty('WP_SITE'))p.setProperty('WP_SITE',C.site);if(!p.getProperty('AGYAN360_API_URL'))p.setProperty('AGYAN360_API_URL',C.imageApi);let s=logSheet();if(!s.getLastRow())s.appendRow(H);nextRun();Logger.log('Setup created trigger. Verify keys, then manually run runNewsPipeline() for test.');}
function runNewsPipeline(){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { nextRun(); return; }
  try {
    const props = PropertiesService.getScriptProperties();
    const groqKey = props.getProperty('GROQ_API_KEY') || '';
    const wpToken = req(props, 'WP_ACCESS_TOKEN');
    const site = props.getProperty('WP_SITE') || C.site;
    const seen = seenLinks();
    const all = [];

    C.feeds.forEach(function(feedConfig) {
      try {
        feedWithRetry(feedConfig[1]).slice(0, 20).forEach(function(item) {
          const urlKey = norm(item.link || item.id || '');
          const titleKey = norm(item.title || '');
          if (urlKey && !seen.has('url:' + urlKey) &&
              !seen.has('title:' + titleKey) && !blocked(item.link)) {
            all.push(Object.assign({}, item, { ft: feedConfig[0], key: urlKey }));
          }
        });
      } catch (err) {
        log('FEED_ERROR', feedConfig[0], '', '', '', '', '', '', '', String(err.message || err));
      }
    });

    all.sort(function(a,b) { return new Date(b.date || 0) - new Date(a.date || 0); });
    if (!all.length) {
      log('NO_ITEMS','','','','','','','','','No new RSS stories after retries and backup feeds');
      return;
    }

    for (let i = 0; i < Math.min(all.length, 6); i++) {
      const item = all[i];
      try {
        const article = makeArticle(item, groqKey);
        if (!article || article.reject || !C.cats.includes(article.category)) {
          log('REJECT',item.ft,item.title,item.link,article && article.title || '',
              article && article.category || '','','','','Not relevant or invalid category');
          continue;
        }
        check(article, item);

        let imageId = '';
        try {
          imageId = makeImage(article, wpToken);
        } catch (imageErr) {
          log('IMAGE_ERROR',item.ft,item.title,item.link,article.title,article.category,
              '','','',String(imageErr.message || imageErr));
          if (C.imageRequired) continue;
        }

        // Podcast generation is intentionally disabled. No audio API call is made.
        const post = makePost(article, site, wpToken, imageId);
        log('DRAFT_CREATED',item.ft,item.title,item.link,article.title,article.category,
            post.ID || post.id || '',post.URL || post.link || '',imageId,
            'WordPress draft created; manual editorial review required');
        markSeen(item.key);
        telegram(props, article, item, post);
        return;
      } catch (itemErr) {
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

function nextRun(){ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='runNewsPipeline').forEach(t=>ScriptApp.deleteTrigger(t));ScriptApp.newTrigger('runNewsPipeline').timeBased().after(C.mins*60000).create();}
function feedWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return feed(url);
    } catch (err) {
      lastError = err;
      if (attempt < 3) Utilities.sleep(1000 * attempt * attempt);
    }
  }
  throw lastError || new Error('RSS failed after retries: ' + url);
}
function feed(u){
  const r = UrlFetchApp.fetch(u, {
    muteHttpExceptions: true,
    followRedirects: true,
    headers: { 'User-Agent': 'Agyan360-Newsroom/1.0 (+https://agyan360.wordpress.com)' }
  });
  if (r.getResponseCode() < 200 || r.getResponseCode() > 299) {
    throw Error('RSS HTTP ' + r.getResponseCode() + ' for ' + u);
  }
  const root = XmlService.parse(r.getContentText()).getRootElement();
  const items = [];
  const channel = root.getChild('channel');
  if (channel) {
    channel.getChildren('item').forEach(function(e) {
      items.push({
        title: txt(e,'title'), link: txt(e,'link'), id: txt(e,'guid'),
        summary: clean(txt(e,'description')), date: txt(e,'pubDate'),
        author: txt(e,'source') || txt(e,'author')
      });
    });
  } else {
    const ns = root.getNamespace();
    root.getChildren('entry', ns).forEach(function(e) {
      const linkEl = e.getChildren('link', ns).find(function(q) {
        return q.getAttribute('href');
      });
      items.push({
        title: txt(e,'title',ns),
        link: linkEl ? linkEl.getAttribute('href').getValue() : '',
        id: txt(e,'id',ns),
        summary: clean(txt(e,'summary',ns) || txt(e,'content',ns)),
        date: txt(e,'published',ns) || txt(e,'updated',ns),
        author: txt(e,'author',ns)
      });
    });
  }
  return items.filter(function(x) { return x.title && (x.link || x.id); });
}

function makeArticle(x,k){let p=['आप अGyan360 के बहु-विषयक हिंदी न्यूज़रूम editor हैं। RSS से मौलिक, तथ्यपरक हिंदी रिपोर्ट, explainers और reviews बनाएं। विषय: general news और verified current affairs, technology, AI, science, consumer products/gadgets, product reviews, entertainment, films/TV reviews, gaming/game reviews, how-to guides, education, business, careers और useful explainers। किसी product/movie/game को personally इस्तेमाल/देखने का झूठा दावा न करें; review को available specs, credible sources और disclosed review basis पर आधारित analysis बताएं। केवल ये categories चुनें: '+C.cats.join(', '),'RSS headline/summary/link ही input है; unseen article/video पढ़ने या देखने का दावा नहीं। Facts, quotes, stats, names, dates, statements या eyewitness details न गढ़ें। Source copy/translate नहीं; original Hindi report/explainer, source attribution और clickable link दें। Hard news neutral, non-sensational; confirmed facts, source/date, unknowns साफ बताएं। Thin RSS पर reject=true, लेख को fake detail से न भरें. HTML only h2,h3,p,ul,ol,li,strong,a; JSON keys reject,title,slug,category,content_html,meta_description,source_name,source_url,tags,image_prompt. image_prompt English 16:9 editorial illustration/product image concept; topic-accurate, no text/logo/watermark, fake documentary scene, real-person likeness, or graphic violence.','Feed: '+x.ft,'Title: '+x.title,'Summary: '+(x.summary||''),'Date: '+(x.date||''),'Publisher: '+(x.author||''),'URL: '+x.link].join('\\n\\n');let messages=[{role:'system',content:'Valid JSON only. Never invent facts.'},{role:'user',content:p}],props=PropertiesService.getScriptProperties(),providers=[{name:'Groq',url:C.groq,key:k,model:C.model,headers:{Authorization:'Bearer '+k},body:{model:C.model,temperature:.2,max_tokens:6500,messages}},{name:'Gemini 3.8 Flash',url:'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key='+encodeURIComponent(props.getProperty('GEMINI_API_KEY')||''),key:props.getProperty('GEMINI_API_KEY'),body:{systemInstruction:{parts:[{text:'Valid JSON only. Never invent facts.'}]},contents:[{role:'user',parts:[{text:p}]}],generationConfig:{temperature:.2,maxOutputTokens:6500,responseMimeType:'application/json'}}},{name:'OpenRouter',url:'https://openrouter.ai/api/v1/chat/completions',key:props.getProperty('OPENROUTER_API_KEY'),model:props.getProperty('OPENROUTER_MODEL')||'openrouter/free',headers:{Authorization:'Bearer '+props.getProperty('OPENROUTER_API_KEY'), 'HTTP-Referer':'https://agyan360.onrender.com','X-Title':'Agyan360'},body:{model:props.getProperty('OPENROUTER_MODEL')||'google/gemini-2.5-flash-lite',temperature:.2,max_tokens:6500,messages}}],errors=[];for(let q of providers){if(!q.key)continue;try{let h=Object.assign({'Content-Type':'application/json'},q.headers||{}),url=q.url;if(!q.key)continue;let payload=q.body;if(q.name==='Gemini')url='https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key='+encodeURIComponent(q.key);let r=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',headers:h,payload:JSON.stringify(payload),muteHttpExceptions:true}),code=r.getResponseCode(),raw=r.getContentText();if(code<200||code>299)throw Error(q.name+' HTTP '+code+': '+raw.slice(0,220));let d=JSON.parse(raw),t=q.name.indexOf('Gemini')===0?d.candidates?.[0]?.content?.parts?.map(z=>z.text||'').join(''):d.choices?.[0]?.message?.content;if(!t)throw Error(q.name+' empty response');t=t.replace(/^\s*```json\s*/i,'').replace(/\s*```\s*$/,'');return JSON.parse(t);}catch(e){errors.push(q.name+': '+String(e.message||e));Logger.log('AI_PROVIDER_FAILOVER '+q.name+' '+String(e));}}throw Error('All AI text providers failed. '+errors.join(' | '));}
function check(a,x){['title','slug','category','content_html','meta_description','source_url','image_prompt'].forEach(k=>{if(!a[k]||typeof a[k]!=='string')throw Error('Missing '+k);});if(!C.cats.includes(a.category)||a.content_html.length<1200||a.source_url!==x.link||!/^https?:\/\//.test(a.source_url))throw Error('Article/category/source validation failed');}
function makeImage(a,w){let p=PropertiesService.getScriptProperties(),api=(p.getProperty('AGYAN360_API_URL')||C.imageApi).replace(/\/$/,''),t=req(p,'AGYAN360_AUTOMATION_TOKEN'),r=UrlFetchApp.fetch(api+'/api/generate-image',{method:'post',contentType:'application/json',headers:{'X-AGYAN360-TOKEN':t},payload:JSON.stringify({prompt:a.image_prompt}),muteHttpExceptions:true});if(r.getResponseCode()!=200)throw Error('Image API '+r.getResponseCode()+': '+r.getContentText().slice(0,300));let d=JSON.parse(r.getContentText()),mime=d.mimeType||'image/png';if(!d.imageBase64)throw Error('No image data');let b=Utilities.newBlob(Utilities.base64Decode(d.imageBase64),mime,'agyan360-'+Date.now()+'.png'),u=UrlFetchApp.fetch(C.wp+encodeURIComponent(PropertiesService.getScriptProperties().getProperty('WP_SITE')||C.site)+'/media/new',{method:'post',headers:{Authorization:'Bearer '+w},payload:{'media[]':b},muteHttpExceptions:true});if(u.getResponseCode()<200||u.getResponseCode()>299)throw Error('WP media '+u.getResponseCode()+': '+u.getContentText().slice(0,300));let m=JSON.parse(u.getContentText()),z=(m.media&&m.media[0])||m,id=Number(z.ID||z.id);if(!id)throw Error('Missing WP media ID');return id;}
// Podcast generation has been removed from the newsroom workflow by design.

function makePost(a,site,w,img){let r=UrlFetchApp.fetch(C.wp+encodeURIComponent(site)+'/posts/new',{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+w},payload:JSON.stringify({title:a.title,content:a.content_html,slug:a.slug,excerpt:a.meta_description,status:C.status,categories:a.category,tags:Array.isArray(a.tags)?a.tags.join(','):'',featured_image:img,format:'standard'}),muteHttpExceptions:true});if(r.getResponseCode()<200||r.getResponseCode()>299)throw Error('WP post '+r.getResponseCode()+': '+r.getContentText().slice(0,500));let d=JSON.parse(r.getContentText());if(d.error)throw Error(JSON.stringify(d.error));return d;}
function telegram(p,a,x,post){
  const token = p.getProperty('TELEGRAM_BOT_TOKEN');
  const chatId = (p.getProperty('TELEGRAM_CHAT_ID') || '').trim();
  if (!token || !chatId) return;
  if (chatId.toLowerCase() === 'agyan360_bot' || chatId.toLowerCase() === '@agyan360_bot' ||
      (!/^-?\\d+$/.test(chatId) && !/^@[A-Za-z0-9_]{5,}$/.test(chatId))) {
    log('TELEGRAM_ERROR','','','','','','','','',
        'TELEGRAM_CHAT_ID must be the numeric user/group ID or an @channel username, not the bot username.');
    return;
  }
  const message = '📝 <b>Agyan360 Draft Created</b>\\n\\n<b>' + esc(a.title) +
    '</b>\\nCategory: ' + esc(a.category) +
    '\\nSource: ' + esc(x.title) +
    '\\n' + esc(x.link) +
    '\\n\\nDraft: ' + esc(post.URL || post.link || 'WordPress') +
    '\\nFeatured image: ' + (post.featured_image ? 'attached' : 'see WordPress draft');
  const response = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      chat_id: chatId, text: message, parse_mode: 'HTML',
      disable_web_page_preview: true
    }),
    muteHttpExceptions: true
  });
  let result = {};
  try { result = JSON.parse(response.getContentText()); } catch (_) {}
  if (response.getResponseCode() !== 200 || !result.ok) {
    log('TELEGRAM_ERROR','','','','','','','','',
        'Telegram HTTP ' + response.getResponseCode() + ': ' + String(result.description || 'sendMessage failed').slice(0,300));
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
  const props = PropertiesService.getScriptProperties();
  props.getProperties().forEach(function(value, key) {
    if (key.indexOf('NEWS_SEEN_URL_') === 0) seen.add('url:' + value);
  });
  return seen;
}

function markSeen(k){
  if (k) PropertiesService.getScriptProperties().setProperty('NEWS_SEEN_URL_' + Utilities.base64EncodeWebSafe(k).slice(0,80), k);
}
function testWPToken(){
  const token = req(PropertiesService.getScriptProperties(), 'WP_ACCESS_TOKEN').trim();
  const response = UrlFetchApp.fetch('https://public-api.wordpress.com/rest/v1.1/me/', {
    method: 'get',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  if (code !== 200) throw new Error('WordPress token check failed (HTTP ' + code + '): ' + response.getContentText().slice(0,300));
  const profile = JSON.parse(response.getContentText());
  Logger.log('WordPress authentication OK for ' + (profile.username || 'authenticated user'));
}
function req(p,k){let v=p.getProperty(k);if(!v)throw Error('Missing Script Property '+k);return v;}
function txt(e,n,ns){let c=ns?e.getChild(n,ns):e.getChild(n);return c?c.getText():'';}
function clean(s){return String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();}
function norm(s){return String(s||'').trim().replace(/[?#].*$/,'').replace(/\/$/,'').toLowerCase();}
function blocked(u){u=String(u||'').toLowerCase();return u.includes('indianexpress.com')||u.includes('timesofindia.indiatimes.com');}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}