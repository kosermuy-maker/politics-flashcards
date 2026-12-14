(() => {
  'use strict';

  const decks = {
    handbook: {
      title: '知识点手册',
      description: '回忆概念、辨析易混点、练习计算。',
      source: '《27 考研政治一页纸·知识点手册》',
    },
    predictions: {
      title: '政治押题课',
      description: '从材料识别考点，闭卷说出答题要点。',
      source: '《政治押题课资料》',
      directory: '#predictions',
      directoryTitle: '押题课题型目录',
      directoryLink: '题型目录',
    },
    lastBattle: {
      title: '最后的战役',
      description: '按原资料顺序背诵 51 个专题。',
      source: '《27 最后的战役》',
      directory: '#last-battle',
      directoryTitle: '最后的战役 · 对照背',
      directoryLink: '查找对照背',
      orderedOnly: true,
    },
  };

  const deckOrder = new Map(Object.keys(decks).map((deck, index) => [deck, index]));
  const cards = [...window.studyCards, ...(window.lastBattleCards ?? [])];
  const memory = window.studyMemory ?? {};
  const predictionSections = new Map((window.predictionOutline ?? []).map((section) => [section.group, section]));
  const predictionCards = new Map();
  for (const section of predictionSections.values()) {
    for (const topic of section.topics) {
      for (const [focus, ...ids] of topic.prompts) {
        for (const id of ids) {
          predictionCards.set(id, {
            scope: `topic:${topic.id}`,
            topic: topic.name,
            label: topic.label ?? section.label,
            focus,
            order: predictionCards.size,
          });
        }
      }
    }
  }
  const key = 'politics-flashcards.progress.v1';
  const intervals = [1, 3, 7, 14, 30];
  const dailyNewLimit = 15;
  const byId = (id) => document.getElementById(id);
  const deckButtons = [...document.querySelectorAll('[data-deck]')];
  const modeButtons = [...document.querySelectorAll('[data-mode]')];
  const gradeButtons = [...document.querySelectorAll('[data-grade]')];
  const groupSelect = byId('group');
  const knowledgeView = byId('knowledge-view');
  const knowledgeDeck = byId('knowledge-deck');
  const knowledgeGroup = byId('knowledge-group');
  const knowledgeSearch = byId('knowledge-search');
  const knowledgeList = byId('knowledge-list');
  const battleReaderActions = byId('battle-reader-actions');
  const battleAnswerToggle = byId('battle-answer-toggle');
  const mobileLayout = window.matchMedia('(max-width: 720px)');
  const installButton = byId('install');
  const installHelp = byId('install-help');
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
  let installPrompt;
  let storageAvailable = true;
  const progress = loadProgress();
  const pendingProgress = Object.create(null);
  const savedDeck = Object.hasOwn(decks, progress.$deck) ? progress.$deck : 'handbook';
  const selection = {
    deck: savedDeck,
    mode: modeForDeck(savedDeck),
    group: 'all',
  };
  selection.group = savedGroup();
  let queue = [];
  let roundSize = 0;
  let completed = 0;
  let revealed = false;
  let hintVisible = false;
  let retried = new Set();
  let battleAnswersOpen = true;

  function modeForDeck(deck) {
    if (decks[deck].orderedOnly) return 'ordered';
    return modeButtons.some((button) => button.dataset.mode === progress.$mode) ? progress.$mode : 'daily';
  }

  function loadProgress() {
    try {
      const data = JSON.parse(localStorage.getItem(key) || '{}');
      return Object.assign(Object.create(null), data);
    } catch {
      storageAvailable = false;
      return Object.create(null);
    }
  }

  function saveProgress(updates) {
    Object.assign(progress, updates);
    Object.assign(pendingProgress, updates);
    try {
      const stored = loadProgress();
      const merged = Object.assign(Object.create(null), stored, pendingProgress);
      localStorage.setItem(key, JSON.stringify(merged));
      Object.assign(progress, merged);
      for (const id of Object.keys(pendingProgress)) delete pendingProgress[id];
      storageAvailable = true;
    } catch {
      storageAvailable = false;
    }
  }

  function dateKey(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
  }

  function inDeck() {
    return cards.filter((card) => card.deck === selection.deck);
  }

  function matchesScope(card, scope) {
    return scope === 'all' || card.group === scope ||
      (scope === 'expanded' && card.kind === 'source') ||
      (Boolean(scope) && predictionCards.get(card.id)?.scope === scope);
  }

  function outlineOrder(card) {
    return predictionCards.get(card.id)?.order ?? Number.MAX_SAFE_INTEGER;
  }

  function inGroup() {
    const pool = inDeck().filter((card) => matchesScope(card, selection.group));
    if (selection.deck === 'predictions') {
      pool.sort((a, b) => outlineOrder(a) - outlineOrder(b) || a.id.localeCompare(b.id));
    }
    return pool;
  }

  function savedGroup() {
    const group = progress[`$group:${selection.deck}`];
    return group === 'expanded' || inDeck().some((card) => matchesScope(card, group)) ? group : 'all';
  }

  function orderKey() {
    return `$ordered:${selection.deck}:${selection.group}`;
  }

  function dailyRank(card, day) {
    let hash = 2166136261;
    for (const letter of `${day}:${card.id}`) {
      hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    }
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    return (hash ^ (hash >>> 13)) >>> 0;
  }

  function isDue(card, today) {
    return progress[card.id] && progress[card.id].due <= today;
  }

  function scopeOptions(pool) {
    const groups = [...new Set(pool.map((card) => card.group))];
    return groups.map((group) => {
      const section = predictionSections.get(group);
      if (!section) return new Option(group, group);
      const options = document.createElement('optgroup');
      options.label = `${group} · ${section.subject}`;
      options.append(new Option(`${group} · 全部主题`, group),
        ...section.topics.map((topic) => new Option(topic.name, `topic:${topic.id}`)));
      return options;
    });
  }

  function rebuildGroups() {
    const allLabel = selection.deck === 'predictions' ? '全部题号' : '全部章节';
    byId('group-label').textContent = selection.deck === 'predictions' ? '题号或专题' : '练习范围';
    const pool = inDeck();
    const options = [new Option(allLabel, 'all')];
    if (pool.some((card) => card.kind === 'source')) options.push(new Option('仅看补全卡', 'expanded'));
    groupSelect.replaceChildren(...options, ...scopeOptions(pool));
    groupSelect.value = selection.group;
  }

  function startRound(focusCard = false) {
    const pool = inGroup();
    completed = 0;
    if (selection.mode === 'ordered') {
      const next = progress[orderKey()];
      completed = next === null ? pool.length : Math.max(0, pool.findIndex((card) => card.id === next));
      queue = pool.slice(completed);
    } else if (selection.mode === 'due') {
      const today = dateKey();
      queue = pool.filter((card) => isDue(card, today))
        .sort((a, b) => Number(Boolean(progress[b.id].needsPractice)) - Number(Boolean(progress[a.id].needsPractice))
          || progress[a.id].due.localeCompare(progress[b.id].due));
    } else if (selection.mode === 'hard') {
      queue = pool.filter((card) => progress[card.id]?.needsPractice);
    } else {
      const today = dateKey();
      const compare = (a, b) => dailyRank(a, today) - dailyRank(b, today) || a.id.localeCompare(b.id);
      const due = pool.filter((card) => isDue(card, today)).sort(compare);
      const fresh = pool.filter((card) => !progress[card.id]).sort(compare);
      const introducedToday = inDeck().filter((card) => progress[card.id]?.dailyFirst === today).length;
      const allowance = Math.max(0, dailyNewLimit - introducedToday);
      queue = [...due, ...fresh.slice(0, allowance)];
    }
    roundSize = completed + queue.length;
    revealed = false;
    hintVisible = false;
    retried = new Set();
    byId('notice').textContent = storageAvailable ? '' : '浏览器存储不可用，刷新可能丢失进度。';
    render();
    if (focusCard) focusCurrent();
  }

  function setMode(mode) {
    if (decks[selection.deck].orderedOnly) return;
    selection.mode = mode;
    saveProgress({ $mode: mode });
    startRound(true);
  }

  function selectDeck(deck) {
    if (selection.deck === deck) return;
    selection.deck = deck;
    selection.mode = modeForDeck(deck);
    selection.group = savedGroup();
    saveProgress({ $deck: deck });
    rebuildGroups();
    startRound();
  }

  function render() {
    const deck = decks[selection.deck];
    const pool = inGroup();
    const today = dateKey();
    const current = queue[0];

    deckButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.deck === selection.deck));
    });
    byId('mode-switch').hidden = Boolean(deck.orderedOnly);
    const hardCount = pool.filter((card) => progress[card.id]?.needsPractice).length;
    modeButtons.forEach((button) => {
      if (button.dataset.mode === 'hard') button.textContent = `难记 ${hardCount}`;
      if (button.dataset.mode === 'ordered') {
        button.textContent = progress[orderKey()] && selection.mode !== 'ordered' ? '继续顺刷' : '顺序刷';
      }
      button.setAttribute('aria-pressed', String(button.dataset.mode === selection.mode));
    });
    byId('deck-title').textContent = deck.title;
    byId('deck-description').textContent = deck.description;
    const directory = byId('deck-directory');
    directory.hidden = !deck.directory;
    if (deck.directory) {
      directory.href = deck.directory;
      directory.textContent = deck.directoryLink;
    }
    byId('due-label').textContent = deck.orderedOnly ? '已学习' : '待复习';
    byId('due-count').textContent = deck.orderedOnly
      ? pool.filter((card) => progress[card.id]).length
      : pool.filter((card) => isDue(card, today)).length;
    byId('new-count').textContent = pool.filter((card) => !progress[card.id]).length;
    byId('known-count').textContent = pool.filter((card) => (progress[card.id]?.streak ?? 0) >= 3).length;
    byId('round-count').textContent = selection.mode === 'ordered'
      ? `顺序刷 · ${roundSize} 张` : `本轮 ${roundSize} 张`;
    byId('progress-area').hidden = roundSize === 0;
    byId('progress').max = Math.max(1, roundSize);
    byId('progress').value = completed;
    byId('progress-label').textContent = `${completed} / ${roundSize}`;

    byId('flashcard').hidden = !current;
    byId('controls').hidden = !current;
    byId('empty').hidden = Boolean(current);
    if (!current) {
      renderEmpty(pool);
      return;
    }
    const classification = predictionCards.get(current.id);
    const topicEl = byId('topic');
    topicEl.replaceChildren();
    if (classification) {
      appendText(topicEl, 'span', current.group, 'topic-q');
      appendText(topicEl, 'span', classification.topic, 'topic-theme');
    } else {
      topicEl.textContent = current.topic;
      if (current.titleHighlighted) {
        topicEl.textContent = '';
        appendText(topicEl, 'mark', current.topic, 'source-highlight');
      }
    }
    byId('study-highlight-label').hidden = !hasSourceHighlight(current);
    const isExpanded = current.kind === 'source';
    byId('face').textContent = (isExpanded ? '补全 · ' : '') + (revealed ? '背面' : '正面');
    byId('flashcard').dataset.face = revealed ? 'answer' : 'question';
    byId('tap-card').hidden = revealed;
    byId('question').textContent = current.question;
    const pointList = byId('study-answer-points');
    const nextPoint = byId('study-next-point');
    const points = battlePoints(current);
    renderSourceHighlights(byId('answer'), revealed && !points ? current.answer : '',
      revealed && !points ? current.answerHighlights : undefined);
    pointList.hidden = !revealed || !points;
    pointList.replaceChildren();
    nextPoint.hidden = true;
    if (!pointList.hidden) appendNextPoint(pointList, nextPoint, points);
    const context = byId('study-source-context');
    context.replaceChildren();
    if (revealed) appendSourceContext(context, current);
    byId('answer-content').hidden = !revealed;
    byId('study-focus').hidden = !revealed || !classification;
    byId('study-focus-label').textContent = revealed ? classification?.label ?? '' : '';
    byId('study-focus-text').textContent = revealed ? classification?.focus ?? '' : '';
    const mistakes = byId('study-mistakes');
    const hasMistakes = Boolean(current.mistakes?.length);
    byId('answer-heading').textContent = hasMistakes ? '正确要点' : '参考要点';
    mistakes.hidden = !revealed || !hasMistakes;
    mistakes.replaceChildren();
    if (!mistakes.hidden) appendMistakes(mistakes, current.mistakes);
    const note = byId('source-note');
    const noteLink = byId('source-note-link');
    note.hidden = !revealed || !current.note;
    byId('source-note-text').textContent = note.hidden ? '' : current.note;
    noteLink.hidden = note.hidden || !current.noteUrl;
    if (!noteLink.hidden) noteLink.href = current.noteUrl;
    const hint = memoryFor(current);
    const hintToggle = byId('hint-toggle');
    byId('front-actions').hidden = revealed;
    byId('study-hint').hidden = !hintVisible || !hint;
    byId('study-hint-text').textContent = hintVisible && hint ? hint : '';
    hintToggle.hidden = !hint;
    hintToggle.textContent = hintVisible ? '收起提示' : '看提示';
    hintToggle.setAttribute('aria-expanded', String(hintVisible));
    byId('grades').hidden = !revealed;
    byId('grades').dataset.orderedOnly = String(Boolean(deck.orderedOnly));
    byId('again-label').textContent = selection.mode === 'ordered' ? '加入难记' : '本轮重背';
    byId('source').textContent = sourceLabel(current);
    const previous = progress[current.id];
    const days = goodInterval(previous);
    byId('good-label').textContent = previous?.due > today
      ? '按原日期再背'
      : `${days === 1 ? '明天' : days + ' 天后'}再背`;
  }

  function renderEmpty(pool) {
    const action = byId('empty-action');
    if (selection.mode === 'ordered') {
      byId('empty-title').textContent = '顺序刷已完成';
      byId('empty-message').textContent = decks[selection.deck].orderedOnly
        ? '这个范围已刷完。可以从头再刷，或打开「查找对照背」。'
        : '这个范围已刷到最后一张。可以从头再刷，或切换到每日随机。';
      action.textContent = '从头顺序刷';
      action.dataset.nextMode = 'restart-ordered';
      return;
    }

    if (selection.mode === 'due') {
      const remaining = pool.filter((card) => isDue(card, dateKey())).length;
      byId('empty-title').textContent = remaining ? '本轮复习完成' : '当前范围已无到期卡';
      byId('empty-message').textContent = remaining
        ? `还有 ${remaining} 张没记住，可以再背一轮。` : '想接着背新卡，可以切回每日随机。';
      action.textContent = remaining ? '再背到期卡' : '进入每日随机';
      action.dataset.nextMode = remaining ? 'due' : 'daily';
      return;
    }

    const unread = pool.some((card) => !progress[card.id]);
    const hardMode = selection.mode === 'hard';
    byId('empty-title').textContent = roundSize ? '本轮练习完成' : hardMode ? '暂无难记卡片' : '今天的随机练习已完成';
    byId('empty-message').textContent = hardMode ? '标为“没记住”或“有点模糊”的卡会出现在这里。'
        : unread ? '每日随机按每份资料最多 15 张新卡安排。想继续，可以切换到顺序刷。'
          : '到期卡片会在下次复习时出现。';
    const hasDue = selection.mode === 'daily' && pool.some((card) => isDue(card, dateKey()));
    action.textContent = hasDue ? '继续复习到期卡' : '进入顺序刷';
    action.dataset.nextMode = hasDue ? 'daily' : 'ordered';
  }

  function focusCurrent() {
    const heading = byId(queue.length ? 'question' : 'empty-title');
    heading.focus({ preventScroll: true });
    if (mobileLayout.matches && heading.getBoundingClientRect().top < 12) window.scrollTo(0, 0);
  }

  function toggleHint() {
    if (!queue.length || revealed || !memoryFor(queue[0])) return;
    hintVisible = !hintVisible;
    render();
    const hint = byId('study-hint');
    if (hintVisible && mobileLayout.matches &&
        hint.getBoundingClientRect().bottom >= byId('controls').getBoundingClientRect().top) {
      hint.scrollIntoView({ block: 'center' });
    }
  }

  function reveal() {
    if (!queue.length || revealed) return;
    revealed = true;
    render();
    const heading = byId('answer-heading');
    heading.focus({ preventScroll: true });
    if (mobileLayout.matches && heading.getBoundingClientRect().bottom >= byId('controls').getBoundingClientRect().top) {
      heading.scrollIntoView({ block: 'center' });
    }
  }

  function goodInterval(previous) {
    return intervals[Math.min(previous?.streak ?? 0, intervals.length - 1)];
  }

  function grade(result) {
    if (!revealed || !queue.length) return;
    const current = queue.shift();
    const previous = progress[current.id];
    const isGood = result === 'good';
    const ordered = selection.mode === 'ordered';
    const repeat = result === 'again' && !ordered && !retried.has(current.id);
    const days = isGood ? goodInterval(previous) : result === 'hard' ? 1 : 0;
    const streak = isGood ? Math.min((previous?.streak ?? 0) + 1, intervals.length) : 0;

    const keepSchedule = isGood && previous?.due > dateKey();
    const record = keepSchedule ? { ...previous, needsPractice: false } : {
      first: previous?.first ?? dateKey(),
      due: dateKey(days),
      streak,
      needsPractice: !isGood,
      dailyFirst: previous ? previous.dailyFirst : selection.mode === 'daily' ? dateKey() : undefined,
    };
    if (repeat) {
      retried.add(current.id);
      queue.splice(Math.min(2, queue.length), 0, current);
      roundSize += 1;
    }
    const updates = { [current.id]: record };
    if (ordered) updates[orderKey()] = queue[0]?.id ?? null;
    saveProgress(updates);

    completed += 1;
    revealed = false;
    hintVisible = false;
    const next = decks[selection.deck].orderedOnly ? '已记录掌握程度和顺序进度。'
      : keepSchedule ? `这张卡下次复习日期仍为 ${previous.due}。`
      : repeat ? '这张卡会在本轮再出现一次。'
        : ordered && result === 'again' ? '已加入难记卡片。'
      : days === 0 ? '这张卡已加回今日待背。'
        : days === 1 ? '这张卡明天再背。' : `这张卡 ${days} 天后再背。`;
    byId('notice').textContent = storageAvailable ? next : `${next} 浏览器存储不可用，刷新会丢失本次进度。`;
    render();
    focusCurrent();
  }

  function sourceLabel(card) {
    const number = card.sourceIndex ? ` · 专题 ${card.sourceIndex}`
      : card.number ? ` · 知识点 ${card.number}` : '';
    return `${decks[card.deck].source} · 印刷页 ${card.page}${number}`;
  }

  function appendText(parent, tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  function battlePoints(card) {
    if (card?.deck !== 'lastBattle') return null;
    let offset = 0;
    return card.answer.split('\n').map((text) => {
      const end = offset + text.length;
      const highlights = card.answerHighlights?.filter(([start, stop]) => start < end && stop > offset)
        .map(([start, stop]) => [Math.max(0, start - offset), Math.min(text.length, stop - offset)]);
      offset = end + 1;
      return { text, highlights };
    });
  }

  function hasSourceHighlight(card) {
    return card.titleHighlighted || Boolean(card.answerHighlights?.length);
  }

  function renderSourceHighlights(parent, text, ranges = []) {
    if (!ranges.length) {
      parent.textContent = text;
      return;
    }
    parent.textContent = '';
    let offset = 0;
    for (const [start, end] of ranges) {
      parent.append(text.slice(offset, start));
      appendText(parent, 'mark', text.slice(start, end), 'source-highlight');
      offset = end;
    }
    parent.append(text.slice(offset));
  }

  function appendSourceContext(parent, card) {
    if (!card.sourceContext) return;
    const context = document.createElement('details');
    context.className = 'source-context';
    appendText(context, 'summary', '资料补充说明');
    appendText(context, 'p', card.sourceContext, 'knowledge-text');
    parent.append(context);
  }

  function appendNextPoint(list, button, points) {
    const index = list.childElementCount;
    if (index >= points.length) return;
    const { text, highlights } = points[index];
    const point = appendText(list, 'li', '');
    renderSourceHighlights(point, text, highlights);
    point.tabIndex = -1;
    button.hidden = index + 1 >= points.length;
    button.textContent = `看第 ${index + 2} 点 · 共 ${points.length} 点`;
    return point;
  }

  function revealNextStudyPoint() {
    const points = battlePoints(queue[0]);
    if (!revealed || !points) return;
    const point = appendNextPoint(byId('study-answer-points'), byId('study-next-point'), points);
    if (!point) return;
    point.focus({ preventScroll: true });
    if (mobileLayout.matches &&
        point.getBoundingClientRect().bottom >= byId('controls').getBoundingClientRect().top) {
      point.scrollIntoView({ block: 'center' });
    }
  }

  function appendMistakes(parent, mistakes) {
    appendText(parent, 'p', '易错辨析', 'mistake-heading');
    for (const mistake of mistakes) {
      const item = document.createElement('div');
      item.className = 'mistake-item';
      appendText(item, 'p', '错误说法：' + mistake.statement, 'mistake-statement');
      appendText(item, 'p', '应这样记：' + mistake.correction, 'mistake-correction');
      parent.append(item);
    }
  }

  function searchText(text) {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  }

  function knowledgeKey(card) {
    return card.number ? `h${card.number}` : card.id;
  }

  function memoryFor(card) {
    return card.hint ?? memory[knowledgeKey(card)];
  }

  function buildKnowledgeEntries() {
    const entries = new Map();
    for (const card of cards) {
      const id = knowledgeKey(card);
      if (!entries.has(id)) {
        entries.set(id, {
          deck: card.deck,
          group: card.group,
          title: card.title ?? card.question,
          hint: memoryFor(card),
          classification: predictionCards.get(card.id),
          cards: [],
        });
      }
      const entry = entries.get(id);
      entry.cards.push(card);
      if (card.number && card.kind === 'source') entry.title = `${card.number} · ${card.topic}`;
    }
    for (const entry of entries.values()) {
      entry.keywords = searchText([entry.title, entry.group, decks[entry.deck].title, entry.hint ?? '',
        predictionSections.get(entry.group)?.subject ?? '', entry.classification?.topic ?? '',
        entry.classification?.focus ?? '',
        ...entry.cards.flatMap((card) => [card.topic, card.question, card.answer, card.note ?? '', card.sourceContext ?? '',
          card.sourceIndex ? `专题 ${card.sourceIndex}` : '',
          ...(card.mistakes ?? []).flatMap((item) => [item.statement, item.correction]),
        ]),
      ].join(''));
    }
    return [...entries.values()].sort((a, b) =>
      deckOrder.get(a.deck) - deckOrder.get(b.deck) ||
      (a.classification?.order ?? -1) - (b.classification?.order ?? -1),
    );
  }

  const knowledgeEntries = buildKnowledgeEntries();

  function rebuildKnowledgeGroups() {
    const pool = cards.filter((card) => knowledgeDeck.value === 'all' || card.deck === knowledgeDeck.value);
    const previous = knowledgeGroup.value;
    const allLabel = knowledgeDeck.value === 'predictions' ? '全部题号' : '全部章节';
    byId('knowledge-group-label').textContent = knowledgeDeck.value === 'predictions' ? '题号或专题' : '章节';
    knowledgeGroup.replaceChildren(new Option(allLabel, 'all'), ...scopeOptions(pool));
    knowledgeGroup.value = pool.some((card) => matchesScope(card, previous)) ? previous : 'all';
  }

  function appendKnowledgeAnswer(parent, card, showQuestion) {
    const block = document.createElement('div');
    block.className = 'knowledge-answer';
    if (showQuestion) appendText(block, 'h3', card.question);
    if (card.note) {
      const note = appendText(block, 'p', card.note, 'source-note');
      if (card.noteUrl) {
        note.append(' ');
        const link = appendText(note, 'a', '查看官方来源');
        link.href = card.noteUrl;
        link.target = '_blank';
        link.rel = 'noopener';
      }
    }
    if (card.mistakes?.length) appendText(block, 'p', '正确要点', 'knowledge-correct-label');
    const points = battlePoints(card);
    if (points) {
      const list = appendText(block, 'ol', '', 'answer-points');
      const button = appendText(block, 'button', '', 'secondary next-point');
      button.type = 'button';
      appendNextPoint(list, button, points);
      button.addEventListener('click', () => appendNextPoint(list, button, points)?.focus());
    } else {
      const answer = appendText(block, 'p', '', 'knowledge-text');
      renderSourceHighlights(answer, card.answer, card.answerHighlights);
    }
    appendSourceContext(block, card);
    if (card.mistakes?.length) {
      const mistakes = document.createElement('section');
      mistakes.className = 'mistake-section';
      mistakes.setAttribute('aria-label', '易错辨析');
      appendMistakes(mistakes, card.mistakes);
      block.append(mistakes);
    }
    appendText(block, 'p', sourceLabel(card), 'source');
    parent.append(block);
  }

  function appendKnowledgeEntry(parent, entry, openAnswer = false) {
    const detail = document.createElement('details');
    detail.className = 'knowledge-entry';
    const label = appendText(detail, 'summary', '');
    const classification = entry.classification;
    if (classification) {
      const card = entry.cards[0];
      appendText(label, 'span', card?.kind === 'source' ? '补全' : '主卡', 'card-kind');
    }
    const title = appendText(label, 'span', '', 'knowledge-prompt-title');
    const titleHighlighted = entry.cards.some((card) => card.titleHighlighted);
    appendText(title, titleHighlighted ? 'mark' : 'span', entry.title, titleHighlighted ? 'source-highlight' : undefined);
    if (entry.cards.some(hasSourceHighlight)) appendText(label, 'span', '原文黄标', 'source-highlight-label');
    const fillAnswer = () => {
      if (!detail.open || detail.childElementCount > 1) return;
      if (entry.hint) {
        const hint = document.createElement('div');
        hint.className = 'memory-hint knowledge-hint';
        appendText(hint, 'strong', '记忆提示');
        appendText(hint, 'p', entry.hint);
        detail.append(hint);
      }
      for (const card of entry.cards) appendKnowledgeAnswer(detail, card, entry.cards.length > 1 || Boolean(card.title));
    };
    detail.addEventListener('toggle', fillAnswer);
    if (openAnswer) {
      detail.open = true;
      fillAnswer();
    }
    parent.append(detail);
    return detail;
  }

  function renderKnowledge() {
    const terms = knowledgeSearch.value.trim().split(/\s+/).filter(Boolean).map(searchText);
    const deck = knowledgeDeck.value;
    const group = knowledgeGroup.value;
    const battleReader = deck === 'lastBattle';
    battleReaderActions.hidden = !battleReader;
    knowledgeSearch.placeholder = battleReader ? '搜专题编号、标题或关键词' : '例如：长征、剩余价值';
    byId('knowledge-title').textContent = decks[deck]?.directoryTitle ?? '全部知识点';
    const matches = knowledgeEntries.filter((entry) =>
      (deck === 'all' || entry.deck === deck) &&
      matchesScope(entry.cards[0], group) &&
      terms.every((term) => entry.keywords.includes(term)),
    );
    const count = matches.reduce((sum, entry) => sum + entry.cards.length, 0);
    battleAnswerToggle.hidden = !matches.length;
    battleAnswerToggle.textContent = battleAnswersOpen ? '收起条目' : '展开条目';
    if (matches.length && matches.every((entry) => entry.classification)) {
      const principles = new Set(matches.filter((entry) => entry.classification)
        .map((entry) => `${entry.classification.scope}::${entry.classification.focus}`)).size;
      byId('knowledge-count').textContent = `共 ${matches.length} 张卡 · ${principles} 条对应原理或要点`;
    } else {
      byId('knowledge-count').textContent = `共 ${matches.length} 项 · ${count} 张卡`;
    }

    const themeStats = new Map();
    for (const entry of matches) {
      const classification = entry.classification;
      if (!classification) continue;
      if (!themeStats.has(classification.scope)) {
        themeStats.set(classification.scope, { principles: new Set(), cards: 0, label: classification.label });
      }
      const stats = themeStats.get(classification.scope);
      stats.principles.add(classification.focus);
      stats.cards += entry.cards.length;
    }

    const list = document.createDocumentFragment();
    let sectionKey;
    let section;
    let theme;
    let themeScope;
    let principleKey;
    let principleBlock;
    for (const entry of matches) {
      const key = `${entry.deck}:${entry.group}`;
      if (key !== sectionKey) {
        sectionKey = key;
        section = document.createElement('section');
        section.className = 'knowledge-section';
        const questionSection = predictionSections.get(entry.group);
        if (questionSection) {
          section.classList.add('prediction-section');
          const heading = document.createElement('header');
          heading.className = 'prediction-section-head';
          appendText(heading, 'h2', entry.group);
          appendText(heading, 'p', questionSection.subject, 'prediction-section-subject');
          const organize = questionSection.label ? `按${questionSection.label}整理` : '';
          if (organize) appendText(heading, 'p', organize, 'prediction-section-label');
          section.append(heading);
        } else {
          appendText(section, 'h2', `${decks[entry.deck].title} · ${entry.group}`);
        }
        list.append(section);
        themeScope = undefined;
        theme = section;
        principleKey = undefined;
      }
      const classification = entry.classification;
      if (classification && classification.scope !== themeScope) {
        themeScope = classification.scope;
        theme = document.createElement('details');
        theme.className = 'knowledge-theme';
        theme.open = terms.length > 0 || group === themeScope;
        const summary = appendText(theme, 'summary', '');
        const stats = themeStats.get(classification.scope);
        appendText(summary, 'span', classification.topic, 'theme-name');
        if (stats) {
          appendText(summary, 'span',
            `${stats.principles.size} 条${stats.label} · ${stats.cards} 张`,
            'theme-count');
        }
        section.append(theme);
        principleKey = undefined;
      }
      if (classification) {
        const currentPrinciple = `${classification.scope}::${classification.label}::${classification.focus}`;
        if (currentPrinciple !== principleKey) {
          principleKey = currentPrinciple;
          principleBlock = document.createElement('div');
          principleBlock.className = 'principle-block';
          const head = appendText(principleBlock, 'p', '', 'principle-head');
          appendText(head, 'strong', classification.label);
          appendText(head, 'span', classification.focus);
          theme.append(principleBlock);
        }
        appendKnowledgeEntry(principleBlock, entry);
      } else {
        appendKnowledgeEntry(theme === section ? section : theme, entry, battleReader && battleAnswersOpen);
      }
    }
    if (!matches.length) appendText(list, 'p', '没有找到匹配的知识点。试试其他关键词或切换章节。', 'knowledge-empty');
    knowledgeList.replaceChildren(list);
  }

  function showView(focusHeading = false) {
    const directoryDeck = Object.keys(decks).find((deck) => decks[deck].directory === location.hash);
    const showKnowledge = location.hash === '#knowledge' || Boolean(directoryDeck);
    byId('study-view').hidden = showKnowledge;
    knowledgeView.hidden = !showKnowledge;
    for (const [id, current] of [['study-nav', !showKnowledge], ['knowledge-nav', showKnowledge]]) {
      const link = byId(id);
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (directoryDeck) {
      if (directoryDeck === 'lastBattle' && knowledgeDeck.value !== directoryDeck) knowledgeSearch.value = '';
      knowledgeDeck.value = directoryDeck;
      rebuildKnowledgeGroups();
    }
    if (showKnowledge) renderKnowledge();
    if (focusHeading) {
      window.scrollTo(0, 0);
      const heading = byId(showKnowledge ? 'knowledge-title' : 'deck-title');
      heading.focus({ preventScroll: true });
    }
  }

  for (const deck of Object.keys(decks)) {
    byId(`${deck}-count`).textContent = cards.filter((card) => card.deck === deck).length;
  }
  for (const button of deckButtons) {
    button.addEventListener('click', () => selectDeck(button.dataset.deck));
  }
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      if (selection.mode !== button.dataset.mode) setMode(button.dataset.mode);
    });
  }
  groupSelect.addEventListener('change', () => {
    selection.group = groupSelect.value;
    saveProgress({ [`$group:${selection.deck}`]: selection.group });
    startRound();
  });
  byId('hint-toggle').addEventListener('click', toggleHint);
  byId('study-next-point').addEventListener('click', revealNextStudyPoint);
  byId('reveal').addEventListener('click', reveal);
  byId('tap-card').addEventListener('click', reveal);
  for (const button of gradeButtons) {
    button.addEventListener('click', () => grade(button.dataset.grade));
  }
  byId('empty-action').addEventListener('click', () => {
    const mode = byId('empty-action').dataset.nextMode;
    if (mode === 'restart-ordered') {
      saveProgress({ [orderKey()]: inGroup()[0]?.id ?? null });
      startRound(true);
    } else {
      setMode(mode);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (!knowledgeView.hidden || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        installHelp.open || event.target.closest('select, input, textarea, [contenteditable]') || !queue.length) return;
    if (event.code === 'Space' && !revealed && !event.target.closest('button')) {
      event.preventDefault();
      reveal();
    }
    if (event.code === 'Space' && revealed && !byId('study-next-point').hidden && !event.target.closest('button')) {
      event.preventDefault();
      revealNextStudyPoint();
    }
    if (revealed && /^[1-3]$/.test(event.key)) {
      event.preventDefault();
      grade(gradeButtons[Number(event.key) - 1].dataset.grade);
    }
  });

  if (appleMobile && !standalone) installButton.hidden = false;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = Boolean(standalone);
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = undefined;
    installButton.hidden = true;
  });
  installButton.addEventListener('click', async () => {
    if (!installPrompt) {
      if (appleMobile) installHelp.showModal();
      return;
    }
    const prompt = installPrompt;
    installPrompt = undefined;
    installButton.hidden = !appleMobile;
    await prompt.prompt();
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((error) => {
        console.warn('离线缓存未启用', error);
      });
    }, { once: true });
  }

  knowledgeDeck.addEventListener('change', () => {
    rebuildKnowledgeGroups();
    renderKnowledge();
  });
  knowledgeGroup.addEventListener('change', renderKnowledge);
  battleAnswerToggle.addEventListener('click', () => {
    battleAnswersOpen = !battleAnswersOpen;
    renderKnowledge();
  });
  byId('battle-study-link').addEventListener('click', () => selectDeck('lastBattle'));
  knowledgeSearch.addEventListener('input', (event) => {
    if (!event.isComposing) renderKnowledge();
  });
  knowledgeSearch.addEventListener('compositionend', renderKnowledge);
  window.addEventListener('hashchange', () => showView(true));

  rebuildGroups();
  startRound();
  rebuildKnowledgeGroups();
  showView();
})();
