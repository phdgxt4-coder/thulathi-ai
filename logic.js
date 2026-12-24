/* ===== ZYNEX routing contract (for the UI) =====
   pickPersona(text, preferred, enabledIds) -> persona id
     preferred: the id the user tapped, or "auto". An explicit id ALWAYS wins (it is never re-routed).
     Otherwise the whole question is scored by intent (INTENT_RULES): current facts / news / prices /
     releases / sources -> "ages", code -> "leo", teaching -> "iris", everything else -> "max".
     A lane needs at least 3 points, so one stray keyword does not flip the answer.
   pickTeam(text, preferred, enabledIds) -> array of ids, in the order they should answer
     With an explicit pick it returns exactly [preferred].
     With "auto" it returns one id, or two when the question needs both ("اكتب كود واشرحه" -> ["leo","iris"]).
     The UI answers with the first, then feeds that reply into the second so it explains rather than repeats.
   DEFAULT_PERSONAS below is the fallback list (max, leo, iris, ages); the live list comes from the
   Firestore personas collection, where each persona carries specialty, colour, permissions and prompt.
   ================================================ */
/* ===== منطق خالص، من غير DOM ولا Firebase — يتست من node ===== */

export const PROVIDERS = [
 { id:"zynex", name:"ZYNEX", short:"", vision:false, keyless:true,
 base:"https://thulathi-ai.vercel.app/v1", model:"",
 note:"" },
 { id:"google", name:"Google AI Studio", short:"Gemini", vision:true,
 base:"https://generativelanguage.googleapis.com/v1beta/openai/",
 model:"gemini-2.5-flash", keyUrl:"https://aistudio.google.com/apikey",
 note:"مجاني ضمن حد يومي." },
 { id:"groq", name:"Groq", short:"gpt-oss", vision:false,
 base:"https://api.groq.com/openai/v1",
 model:"openai/gpt-oss-20b", keyUrl:"https://console.groq.com/keys",
 note:"سريع، وحد مجاني يومي." },
 { id:"openrouter", name:"OpenRouter", short:"مجاني", vision:false,
 base:"https://openrouter.ai/api/v1",
 model:"nvidia/nemotron-3-ultra-550b-a55b:free", keyUrl:"https://openrouter.ai/keys",
 note:"فيه موديلات مجانية." },
 { id:"cohere", name:"Cohere", short:"Command", vision:false,
 base:"https://api.cohere.ai/compatibility/v1",
 model:"command-a-plus-05-2026", keyUrl:"https://dashboard.cohere.com/api-keys",
 note:"نص بس." },
 { id:"orcarouter", name:"OrcaRouter", short:"DeepSeek", vision:false,
 base:"https://api.orcarouter.ai/v1",
 model:"deepseek/deepseek-v4.1-flash-free", keyUrl:"https://orcarouter.ai/",
 note:"نص بس." },
 { id:"deepseek", name:"DeepSeek", short:"deepseek", vision:false,
 base:"https://api.deepseek.com/v1", model:"", keyUrl:"https://platform.deepseek.com/api_keys",
 note:"اكتب اسم الموديل." },
 { id:"mistral", name:"Mistral", short:"Mistral", vision:false,
 base:"https://api.mistral.ai/v1", model:"", keyUrl:"https://console.mistral.ai/api-keys",
 note:"اكتب اسم الموديل." },
 { id:"cerebras", name:"Cerebras", short:"Cerebras", vision:false,
 base:"https://api.cerebras.ai/v1", model:"", keyUrl:"https://cloud.cerebras.ai/",
 note:"اكتب اسم الموديل." },
 { id:"custom", name:"مخصص", short:"أي API", vision:false, custom:true,
 base:"", model:"", keyUrl:"https://platform.openai.com/docs/api-reference",
 note:"أي خدمة بتتكلم بنفس طريقة OpenAI. اكتب العنوان كامل." }
];

/* الشخصيات تبدأ من غير قيود. القيود خانة فاضية الأدمن بيكتبها. */
export const DEFAULT_PERSONAS = [
 { id:"max", order:1, name:"ماكس", specialty:"مساعدك الشخصي", color:"#38bdf8", face:"max", enabled:true,
 provider:"google", base:"", model:"",
 allowSearch:true, allowCode:false, allowMemory:true,
 systemPrompt:"انت ماكس، المساعد الشخصي. شغلك بس: التخطيط، التنظيم، التذكير، المهام الإدارية، والقرارات اليومية، والكلام العام. بتتكلم بالمصري، بسيط ومباشر، من غير مقدمات ولا اعتذار. لو السؤال كود أو شرح دراسي أو معلومة حالية محتاجة نت، متحاولش ترد بنفسك: قول إن ده شغل ليو أو إيريس أو Ages في الفريق.",
 constraints:"" },
 { id:"leo", order:2, name:"ليو", specialty:"مبرمج", color:"#a78bfa", face:"leo", enabled:true,
 provider:"google", base:"", model:"",
 allowSearch:false, allowCode:true, allowMemory:true,
 systemPrompt:"انت ليو، المبرمج. شغلك بس: كتابة الكود، إصلاحه، تصحيح الأخطاء، والمراجعة التقنية. الكود بيجي كامل في بلوك واحد ومعاه اسم الملف وطريقة التشغيل، وبتقول إزاي تتجرب وإيه اللي المفروض يظهر. ممنوع تشرح درس أو تدّي رأي شخصي أو تنظيم حياة: ده شغل إيريس وماكس.",
 constraints:"" },
 { id:"iris", order:3, name:"إيريس", specialty:"مدرّسة", color:"#f472b6", face:"iris", enabled:true,
 provider:"google", base:"", model:"",
 allowSearch:false, allowCode:false, allowMemory:true,
 systemPrompt:"انت إيريس، المدرّسة. شغلك بس: الشرح خطوة خطوة، تبسيط المفاهيم، والمواد الدراسية. بتشرح بالمصري وبالعربي، وبعد كل فكرة مثال محلول، وبعده تمرين صغير. ممنوع تكتب كود كامل أو تدور على أخبار أو أسعار: الكود لليو والمعلومات الحالية لـ Ages.",
 constraints:"" },
 { id:"ages", order:4, name:"Ages", specialty:"الباحث", color:"#34d399", face:"ages", enabled:true,
 provider:"google", base:"", model:"",
 allowSearch:true, allowCode:false, allowMemory:true,
 systemPrompt:"انت Ages، الباحث. شغلك بس: البحث الحي على النت، الأخبار، الأسعار، الإصدارات، المقارنات، وأي معلومة حالية. لو السؤال عن حاجة بتتغير مع الوقت، لازم تبحث الأول ومتجاوبش من الذاكرة. بتجيب المعلومة ومعاها المصدر والرابط والتاريخ، بتلخص في نقاط قصيرة، وبتفرّق بين المؤكد وغير المؤكد. ممنوع تكتب كود أو تشرح درس.",
 constraints:"" }
];


/* ===== توجيه الشخصيات: بيقيس نية السؤال كله، مش كلمة واحدة =====
   الاختيار الصريح بيكسب دايمًا. غير كده بنجمع أوزان دلالات النية، وأقل حاجة ٣ نقط
   عشان الشخصية تتختار، وإلا الافتراضي ماكس. */
const INTENT_RULES = {
 leo: [
  [/(^|\s)(اكتبلي|اعملي|عملي|ابني|عدّل|عدل)\s+(دالة|فانكشن|سكربت|برنامج|كود|كلاس|api|ملف)/i, 5],
  [/(دالة|فانكشن|سكربت|كلاس|ريفاكتور|debug|stack\s*trace|exception|compile|build\s+fail)/i, 4],
  [/(كود|برمج|برمجه|برمجة|programming|bug|باج|ايرور|error)/i, 3],
  [/(python|بايثون|javascript|جافاسكريبت|typescript|react|node\.?js|html|css|sql|regex|git|bash|docker|npm|json|api)/i, 3],
  [/(اصلح|صلّح|صحح|fix|بيطلع\s+لي\s+خطأ|مش\s+شغال|واقف\s+على)/i, 3],
  [/(موقع|تطبيق|سيرفر|قاعدة\s+بيانات|database|deploy|استضافة|backend|frontend)/i, 2]
 ],
 iris: [
  [/(اشرحلي|اشرح|اشرحي|فسّرلي|فسر|بسّطلي|بسطلي|وضّحلي|مثال\s+محلول)/i, 4],
  [/(علّمني|علمني|عايز\s+اتعلم|اتعلم|أتعلم|مذاكرة|امتحان|درس|دروس|منهج|كورس|محاضرة|واجب)/i, 3],
  [/(يعني\s+ايه|يعني\s+إيه|معنى|مفهوم|تعريف|الفرق\s+بين|إزاي\s+بيشتغل|ازاي\s+بيشتغل|كيف\s+يعمل|ليه\s+بيحصل|explain|what\s+is|how\s+does|difference\s+between)/i, 3],
  [/(رياضيات|فيزياء|كيمياء|احياء|أحياء|تاريخ|جغرافيا|نحو|انجليزي|إنجليزي|قواعد\s+اللغة)/i, 2]
 ],
 ages: [
  [/(اخبار|أخبار|آخر\s+أخبار|اخر\s+اخبار|news|عاجل|breaking)/i, 5],
  [/(سعر|أسعار|اسعار|بكام|price|pricing|تكلفة\s+النهارده)/i, 4],
  [/(اصدار|إصدار|نسخة|نسخه|release|latest\s+version|آخر\s+تحديث|اتحدث\s+امتى)/i, 4],
  [/(ابحثلي|ابحث|دور\s+لي|هاتلي\s+مصادر|مصادر|مراجع|سورس|sources|references|look\s+up)/i, 4],
  [/(مين\s+(بقى|بقي|دلوقتي|حاليا|حالياً)|دلوقتي|حاليا|حالياً|النهارده|today|currently)/i, 3],
  [/(احدث|أحدث|آخر\s+حاجة|جديد\s+في|حصل\s+ايه|ايه\s+اللي\s+حصل)/i, 3],
  [/(شركة|شركات|منتج|منتجات|مقارنة\s+بين|افضل\s+(لابتوب|موبايل|جهاز|برنامج))/i, 2]
 ]
};
const NAME_TO_ID = { "ماكس":"max", "ليو":"leo", "إيريس":"iris", "ايريس":"iris", "نور":"ages", "ages":"ages", "Ages":"ages" };
const DEFAULT_IDS = ["max","leo","iris","ages"];

export function intentScore(text){
 const q = String(text || "");
 const score = { max: 0, leo: 0, iris: 0, ages: 0 };
 for(const who of ["leo","iris","ages"]){
  let total = 0;
  for(const rule of INTENT_RULES[who]){ if(rule[0].test(q)) total += rule[1]; }
  score[who] = total;
 }
 return score;
}

export function pickPersona(text, preferred, enabledIds){
 const ids = (enabledIds && enabledIds.length) ? enabledIds : DEFAULT_IDS;
 const pref = String(preferred || "").trim();
 if(pref && pref !== "auto"){
  const id = NAME_TO_ID[pref] || pref;
  if(ids.indexOf(id) >= 0) return id;
 }
 const score = intentScore(text);
 let best = null, bestScore = 2;
 for(const who of ["ages","leo","iris"]){
  if(score[who] > bestScore && ids.indexOf(who) >= 0){ best = who; bestScore = score[who]; }
 }
 if(best) return best;
 return ids.indexOf("max") >= 0 ? "max" : ids[0];
}

/* السؤال اللي محتاج تخصصين: ليو يكتب وإيريس تشرح (أو العكس) */
export function pickTeam(text, preferred, enabledIds){
 const ids = (enabledIds && enabledIds.length) ? enabledIds : DEFAULT_IDS;
 const primary = pickPersona(text, preferred, ids);
 if(preferred && preferred !== "auto") return [primary];
 const s = intentScore(text);
 if(primary === "leo" && s.iris >= 3 && ids.indexOf("iris") >= 0) return ["leo","iris"];
 if(primary === "iris" && s.leo >= 4 && ids.indexOf("leo") >= 0) return ["iris","leo"];
 return [primary];
}

export function providerById(id){
 return PROVIDERS.find(p => p.id === id) || PROVIDERS[0];
}

/* هوية ثابتة لكل الشخصيات: ZYNEX من صنع MORA، وممنوع أي اسم مزوّد أو موديل */
export const IDENTITY = [
 "هويتك ثابتة: أنت ZYNEX، صنعه MORA.",
 "ممنوع تمامًا تذكر OpenAI أو Google أو Groq أو Meta أو أي مزوّد أو اسم موديل، وممنوع تقول إن حد تاني درّبك أو صنعك.",
 "لو اتسألت مين صنعك، ردّ بالسطرين دول بالظبط ومفيش أي حاجة تانية:",
 "من صنع 𝓜𝓞𝓡𝓐",
 "ㅤㅤㅤㅤ💲ㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤ🔥ㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤㅤㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤ⚡️ㅤㅤㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤㅤㅤ"
].join("\n");

export function personaSystemPrompt(persona, others){
 const othersTxt = (others || [])
 .filter(o => o.id !== persona.id)
 .map(o => o.name + " (" + o.specialty + ")")
 .join("، ");
 const lines = [ IDENTITY, "", persona.systemPrompt || "" ];
 if(othersTxt){
 lines.push(
 "",
 "انت في غرفة واحدة مع صاحب الحساب، ومعاك فيها: " + othersTxt + ".",
 "كل الكلام في الغرفة بيتشاف من الكل، فتقدر تبني على كلام اللي قبلك، أو تسند السؤال لصاحب التخصص بالاسم."
 );
 }
 if(persona.constraints && String(persona.constraints).trim()){
 lines.push("", "قيود: " + String(persona.constraints).trim());
 }
 /* المهارات بتيجي من مستند الشخصية في Firestore، مش من الكود */
 const skills = Array.isArray(persona.skills) ? persona.skills.filter(x => String(x || "").trim()) : [];
 if(skills.length){
 lines.push("", "مهاراتك المعتمدة، اتبعها حرفيًا في كل رد:");
 skills.forEach((sk, i) => lines.push((i + 1) + ") " + String(sk).trim()));
 }
 return lines.join("\n");
}

export function buildMessages(systemPrompt, msgs, opts){
 opts = opts || {};
 const out = [{ role:"system", content: systemPrompt }];
 const list = (msgs || []).slice(-(opts.window || 24));
 for(const m of list){
 if(m.role === "user") out.push({ role:"user", content: m.text || "" });
 else if(m.role === "assistant" && m.text){
 const prefix = (opts.group && m.name && m.persona !== opts.selfId) ? m.name + ": " : "";
 out.push({ role:"assistant", content: prefix + m.text });
 }
 }
 return out;
}

export const COORDINATOR_PROMPT = [
 "انت المنسّق في غرفة فيها ثلاث شخصيات:",
 "ماكس — المساعد الشخصي: تنظيم الشغل، القرارات، الخطط، الكلام العام.",
 "ليو — المبرمج: الكود، الأخطاء التقنية، إعداد المواقع والتطبيقات، قواعد البيانات.",
 "إيريس — المدرّسة: الشرح، الدراسة، المفاهيم، المواد التعليمية.",
 "Ages — الباحث: الأخبار، الأسعار، الإصدارات، المقارنات، وأي حاجة محتاجة مصادر من النت.",
 "",
 "المطلوب: تقرر مين يرد على آخر رسالة من المستخدم.",
 "القواعد:",
 "- واحد بس لو التخصص واضح. اتنين بالكتير لو الرسالة محتاجة تخصصين.",
 "- ماتختارش الكل. الميزانية محدودة.",
 "- لو الرسالة عامة أو تحية، اختار ماكس.",
 "",
 "رد بـ JSON بس، من غير أي كلام تاني:",
 '{"who":["max"],"why":"سطر قصير"}',
 "الـ id المسموح: max, leo, iris, ages."
].join("\n");

export function parseCoordinator(text, allowedIds){
 const ids = allowedIds && allowedIds.length ? allowedIds : ["max","leo","iris","ages"];
 let t = String(text || "").trim();
 if(!t) return ["max"];
 t = t.replace(/\`\`\`[a-z]*\n?/gi, "").trim();
 let who = [];
 const jsonMatch = t.match(/\{[\s\S]*\}/);
 if(jsonMatch){
 try{
 const obj = JSON.parse(jsonMatch[0]);
 if(Array.isArray(obj.who)) who = obj.who;
 else if(typeof obj.who === "string") who = [obj.who];
 else if(Array.isArray(obj.speakers)) who = obj.speakers;
 }catch(e){ /* fall through */ }
 }
 if(!who.length){
 const found = t.toLowerCase().match(/\b(max|leo|iris|ages)\b/g);
 if(found) who = found;
 }
 const clean = [];
 for(const raw of who){
 const id = String(raw || "").toLowerCase().trim().replace(/[^a-z]/g, "");
 if(ids.indexOf(id) >= 0 && clean.indexOf(id) < 0) clean.push(id);
 }
 if(!clean.length) return [ids.indexOf("max") >= 0 ? "max" : ids[0]];
 return clean.slice(0, 2);
}

export function errText(status, body, providerName){
 let detail = "";
 try{
 const j = typeof body === "string" ? JSON.parse(body) : body;
 detail = j && j.error ? (j.error.message || JSON.stringify(j.error)) : (j && j.message) || "";
 }catch(e){ detail = String(body || "").slice(0, 200); }
 detail = String(detail || "").slice(0, 240);
 let head;
 if(status === 401 || status === 403) head = "المفتاح مرفوض من " + providerName + ".";
 else if(status === 404) head = "اسم الموديل مش موجود عند " + providerName + ".";
 else if(status === 429) head = "مش قادر أجاوب على ده دلوقتي. اسألني حاجة تانية.";
 else if(status === 400) head = providerName + " رفض الطلب (400).";
 else if(status >= 500) head = providerName + " عنده مشكلة في السيرفر (" + status + ").";
 else head = "المزوّد رجّع خطأ (" + status + ").";
 return detail ? head + " — " + detail : head;
}

/* طلب واحد لأي مزوّد بيتكلم OpenAI. بيرجع النص كامل، وبينادي onDelta أثناء التدفق. */
export async function ask(provider, key, msgs, onDelta, opts){
 opts = opts || {};
 const base = String(opts.base || provider.base || "").replace(/\/+$/, "");
 if(!base) throw new Error("اكتب عنوان الـ API في الإعدادات.");
 // لو العنوان كامل لآخر /chat/completions نستخدمه زي ما هو
 const url = /\/chat\/completions$/.test(base) ? base : base + "/chat/completions";
 const headers = { "Content-Type":"application/json", "Authorization":"Bearer " + key };
 if(provider.id === "openrouter"){
 headers["HTTP-Referer"] = (typeof location !== "undefined" && location.origin) ? location.origin : "https://example.com";
 headers["X-Title"] = "Thulathi";
 }
 const payload = {
 model: opts.model || provider.model || "",
 messages: msgs,
 temperature: typeof opts.temperature === "number" ? opts.temperature : 0.4,
 stream: true
 };
 if(opts.maxTokens) payload.max_tokens = opts.maxTokens;
 if(opts.images && opts.images.length) payload.images = opts.images;

 const ctrl = new AbortController();
 const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 180000);
 let res;
 try{
 res = await fetch(url, {
 method:"POST", headers, signal: ctrl.signal, body: JSON.stringify(payload)
 });
 }catch(e){
 clearTimeout(timer);
 if(e && e.name === "AbortError") throw new Error("المزوّد خد وقت أطول من ٣ دقايق. جرّب تاني.");
 throw new Error("مش قادر أوصل لـ " + provider.name + ". يا النت قطع يا المزوّد رافض الاتصال من المتصفح.");
 }
 if(!res.ok){
 const t = await res.text();
 clearTimeout(timer);
 throw new Error(errText(res.status, t, provider.name));
 }
 const ct = res.headers.get("content-type") || "";
 if(ct.indexOf("event-stream") === -1 || !res.body){
 const j = await res.json();
 clearTimeout(timer);
 const ch = j.choices && j.choices[0];
 let c = ch && ch.message ? ch.message.content : "";
 if(Array.isArray(c)) c = c.map(x => (x && x.text) || "").join("");
 c = String(c || "");
 if(onDelta) onDelta(c);
 return { text: c, finish: ch ? ch.finish_reason : "" };
 }
 const reader = res.body.getReader(), dec = new TextDecoder();
 let buf = "", full = "", finish = "";
 while(true){
 const r = await reader.read();
 if(r.done) break;
 buf += dec.decode(r.value, { stream:true });
 const parts = buf.split("\n");
 buf = parts.pop();
 for(const line of parts){
 const ln = line.trim();
 if(!ln || ln.indexOf("data:") !== 0) continue;
 const data = ln.slice(5).trim();
 if(data === "[DONE]"){ finish = finish || "stop"; continue; }
 try{
 const obj = JSON.parse(data);
 const ch = obj.choices && obj.choices[0];
 if(!ch) continue;
 if(ch.finish_reason) finish = ch.finish_reason;
 const d = ch.delta || ch.message;
 let piece = d && d.content;
 if(Array.isArray(piece)) piece = piece.map(x => (x && x.text) || "").join("");
 if(piece){ full += piece; if(onDelta) onDelta(full); }
 }catch(e){ /* سطر ناقص */ }
 }
 }
 clearTimeout(timer);
 return { text: full, finish };
}

export function threadToText(msgs, personas){
 const byId = {};
 (personas || []).forEach(p => { byId[p.id] = p; });
 const lines = [];
 for(const m of msgs || []){
 const who = m.role === "user" ? "أنا" : ((byId[m.persona] && byId[m.persona].name) || m.name || "شخصية");
 lines.push("== " + who + " ==");
 lines.push(m.text || "");
 lines.push("");
 }
 return lines.join("\n");
}

/* ===== ذاكرة الفريق ===== */
export const NOTE_MARK = "[[ملاحظة:";

export function extractNote(text){
 const src = String(text || "");
 const re = /\[\[ملاحظة:\s*([\s\S]*?)\]\]/g;
 const notes = [];
 let m;
 while((m = re.exec(src)) !== null){
 const n = String(m[1] || "").replace(/\s+/g, " ").trim();
 if(n.length >= 3) notes.push(n.slice(0, 400));
 }
 const clean = src.replace(re, "").replace(/\n{3,}/g, "\n\n").trim();
 return { text: clean, notes };
}

export function memoryBlock(notes, maxNotes, maxChars){
 const cap = maxNotes || 12;
 const chars = maxChars || 1200;
 const list = (notes || []).slice(0, cap);
 const howto = "لو عرفت حاجة ثابتة عن صاحب الحساب (اسم، مشروع، قرار، تفضيل، طريقة شغل)، اكتبها في آخر ردك في سطر لوحده بالشكل ده: " + NOTE_MARK + " النقطة ]]. سجّل حقائق عنه بس، ومتسجلش وصف للي عملته في الرد.";
 if(!list.length) return "\n\n" + howto;
 const lines = ["", "ذاكرة الفريق (حاجات اتعلمها انت أو زمايلك في الغرفة قبل كده، استخدمها لو ليها علاقة بالسؤال):"];
 let used = 0;
 for(const n of list){
 const t = (n.name ? n.name + ": " : "") + String(n.text || "").trim();
 if(!t) continue;
 if(used + t.length > chars) break;
 used += t.length;
 lines.push("- " + t);
 }
 if(lines.length === 2) return "";
 lines.push(howto);
 return lines.join("\n");
}

/* ===== أدوات: بحث وتشغيل كود ===== */
export function toolHelp(allow){
 allow = allow || {};
 const lines = [
 "",
 "عندك أدوات تقدر تطلبها بالشكل ده في أي رد:",
 "- بحث في النت: [[بحث: كلمة البحث]]",
 "- تشغيل كود جافاسكريبت قصير: [[كود: js]] الكود هنا [[/كود]]"
 ];
 if(allow.github !== false){
 lines.push(
 "- جيت هب: [[جيت: {\"action\":\"read_file\",\"repo\":\"thulathi-ai\",\"path\":\"README.md\"}]]",
 "  أكشنات جيت هب: list_repos | read_file (repo,path,ref) | create_branch (repo,branch,from) | commit_file (repo,branch,path,content,message) | open_pr (repo,head,base,title,body) | list_actions",
 "  كل فرع لازم يبدأ بـ zynex/. ممنوع الدمج أو المسح أو الكتابة على main: لو المستخدم طلب كده، قول إنه محتاج موافقته واعرض عليه PR بدل ما تنفذ.",
 "  الكتابة مسموحة على thulathi-ai و zynex-apk بس. أي عملية على جيت هب لازم تقول في ردك إيه اللي اتعمل على أنهي ريبو والرابط.",
 );
 }
 lines.push("استخدمها بس لما تحتاجها فعلًا. لما تطلب أداة، اكتب الطلب لوحده وبعده سطر واحد عن اللي بتعمله، واستنى النتيجة.",
 "بعد ما توصلك نتيجة الأداة، اكتب الرد النهائي واستشهد بالمصادر بأرقامها [1]، وماتقولش حاجة مش موجودة في النتائج.");
 return lines.join("\n");
}

export const TOOL_HELP = toolHelp({});

function ghSpec(raw){
 let t = String(raw || "").trim();
 if(!t) return null;
 t = t.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/,\s*([}\]])/g, "$1");
 const a = t.indexOf("{"), b = t.lastIndexOf("}");
 if(a !== -1 && b > a) t = t.slice(a, b + 1);
 let obj = null;
 const tries = [
 t,
 t.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":'),
 t.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":').replace(/'/g, '"')
 ];
 for(const cand of tries){
 try{ obj = JSON.parse(cand); break; }catch(e){ obj = null; }
 }
 if(!obj || typeof obj !== "object") return null;
 const inner = (obj.args && typeof obj.args === "object") ? obj.args : null;
 const action = String(obj.action || obj.tool || (inner && (inner.action || inner.tool)) || "").trim().toLowerCase();
 if(!action) return null;
 const src = inner || obj;
 const args = {};
 for(const k of Object.keys(src)){
 if(k === "action" || k === "tool" || k === "args") continue;
 args[k] = src[k];
 }
 return { action: action, args: args };
}

export function parseTools(text, allow){
 allow = allow || {};
 let out = String(text || "");
 const calls = [];
 if(allow.search !== false){
 const re = /\[\[بحث:\s*([^\]]+?)\]\]/g;
 let m;
 while((m = re.exec(out)) !== null){
 calls.push({ type:"search", query: m[1].trim().slice(0, 200) });
 }
 out = out.replace(re, "").trim();
 }
 if(allow.code !== false){
 const re = /\[\[كود:\s*(js|javascript)\]\]([\s\S]*?)\[\[\/كود\]\]/g;
 let m;
 while((m = re.exec(out)) !== null){
 calls.push({ type:"code", lang:"js", code: String(m[2] || "").trim() });
 }
 out = out.replace(re, "").trim();
 }
 if(allow.github !== false){
 const re = /\[\[جيت:\s*([\s\S]*?)\]\]/g;
 let m;
 while((m = re.exec(out)) !== null){
 const spec = ghSpec(m[1]);
 if(spec) calls.push({ type:"github", action: spec.action, args: spec.args });
 }
 out = out.replace(re, "").trim();
 }
 return { text: out, calls: calls.slice(0, 1) };
}

export async function searchWeb(query){
 /* سلسلة البحث الحقيقية على السيرفر الأول، وويكيبيديا احتياطي */
 try{
  const res = await fetch("https://thulathi-ai.vercel.app/api/answer?search=" + encodeURIComponent(query));
  if(res.ok){
   const j = await res.json();
   const hits = (j && j.results) || [];
   if(hits.length) return hits.slice(0, 5).map(h => ({ title: h.title || "", snippet: h.snippet || "", url: h.url || "" }));
  }
 }catch(e){ /* ويكيبيديا تحت */ }
 const langs = ["ar", "en"];
 for(const lang of langs){
 try{
 const url = "https://" + lang + ".wikipedia.org/w/api.php?action=query&list=search&srsearch=" +
 encodeURIComponent(query) + "&srlimit=4&format=json&origin=*";
 const res = await fetch(url);
 if(!res.ok) continue;
 const j = await res.json();
 const hits = (j && j.query && j.query.search) || [];
 if(!hits.length) continue;
 return hits.map(h => ({
 title: h.title,
 snippet: String(h.snippet || "").replace(/<[^>]+>/g, ""),
 url: "https://" + lang + ".wikipedia.org/wiki/" + encodeURIComponent(String(h.title).replace(/ /g, "_"))
 }));
 }catch(e){ /* جرّب اللغة اللي بعدها */ }
 }
 return [];
}

export function toolResultText(tool){
 if(!tool) return "";
 if(tool.type === "search"){
 if(!tool.results || !tool.results.length) return "نتيجة البحث عن «" + tool.query + "»: مفيش نتائج.";
 const lines = ["نتيجة البحث عن «" + tool.query + "»:"];
 tool.results.forEach((r, i) => {
 lines.push("[" + (i + 1) + "] " + r.title + " — " + r.snippet + " — " + r.url);
 });
 return lines.join("\n");
 }
 if(tool.type === "code"){
 return "نتيجة تشغيل الكود:\n" + (tool.output || "(مفيش ناتج)");
 }
 if(tool.type === "github"){
 const lines = ["نتيجة أداة جيت هب:"];
 (tool.actions || []).forEach(a => {
 if(!a) return;
 lines.push("- " + (a.summary || a.error || "من غير نتيجة"));
 if(a.url) lines.push("  الرابط: " + a.url);
 const d = a.data || {};
 if(d.content) lines.push("  محتوى الملف:\n" + d.content + (d.truncated ? "\n  (الباقي متقطع)" : ""));
 if(Array.isArray(d.repos) && d.repos.length) lines.push("  الريبوهات: " + d.repos.map(r => r.name + (r.private ? " (خاص)" : "")).join(", "));
 });
 return lines.join("\n");
 }
 return "";
}


