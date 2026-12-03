import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { appFixture, baseKey, oldItem, plain } from "./app-fixture.mjs";

function continuousFixture({ touch = false, chapter = 4 } = {}) {
  const fixture = appFixture({ touch });
  const { app } = fixture;
  const extra = {
    id: "other-year", title: "另一个年份", year: "2040", courseId: "english2", courseTitle: "英语二", clozeCount: 3,
    cards: [
      { type: "section", title: "不应显示的年份分组" },
      { type: "card", id: "card-test", examId: "other-year", clozeCount: 2,
        sentenceLines: ['A <font color="#ffff00">beta</font> and <font color="#ffff00">delta</font> sentence.'],
        translationLine: "翻译：<u>另一个完整句子。</u>", searchableText: "beta delta",
        terms: [{ id: "term-0", title: "beta", lines: ["**beta**：<u>第二个。</u>"] },
          { id: "term-1", title: "delta", lines: ["**delta**：<u>第四个。</u>"] }] },
      { type: "card", id: "card-2", examId: "other-year", clozeCount: 1,
        sentenceLines: ["Gamma follows."], translationLine: "翻译：<u>伽马接着出现。</u>", searchableText: "gamma",
        terms: [{ id: "term-0", title: "gamma", lines: ["**gamma**：<u>第三个。</u>"] }] },
    ],
  };
  app.state.exams.push(extra);
  app.state.examById.set(extra.id, extra);
  const selections = [["year-test", "card-test", "term-0", 1], ["other-year", "card-test", "term-0", 2],
    ["other-year", "card-test", "term-1", 1], ["other-year", "card-2", "term-0", 1]];
  for (const [examId, cardId, termId, reviewRound] of selections) {
    app.state.library[app.makeKey(examId, cardId, termId, chapter)] = {
      examId, cardId, termId, reviewRound, reviewChapter: chapter, addedAt: "2026-12-03T00:00:00.000Z",
    };
  }
  app.state.library[app.makeKey("year-test", "card-test", "term-0", 2)] = {
    ...oldItem, reviewChapter: 2, reviewRound: 2,
  };
  app.switchReviewChapter(chapter);
  return fixture;
}

test("chapter four combines all years into a numbered review list and counts sentences separately from words", () => {
  const { app, nodes } = continuousFixture();
  assert.equal(app.state.mode, "review");
  assert.equal(app.continuousReviewCards().length, 3);
  assert.equal(app.continuousReviewCards().reduce((sum, card) => sum + card.terms.length, 0), 4);
  assert.match(nodes.get("#statsStrip").innerHTML, /<strong>3<\/strong><span>总句子/);
  assert.match(nodes.get("#statsStrip").innerHTML, /<strong>4<\/strong><span>本轮词条/);
  const html = nodes.get("#content").innerHTML;
  assert.equal((html.match(/class="card review-card"/g) || []).length, 3);
  for (const n of [1, 2, 3]) assert.ok(html.includes(`${n} / 3`));
  assert.match(html, /另一个完整句子/);
  assert.doesNotMatch(html, /不应显示的年份分组|2040|另一个年份/);
  assert.deepEqual(plain(app.continuousReviewCards().map((card) => [card.examId, card.id])),
    [["year-test", "card-test"], ["other-year", "card-test"], ["other-year", "card-2"]]);
  assert.equal(nodes.get("#studyMode").hidden, true);
  assert.match(nodes.get("#yearList").innerHTML, /全部内容/);
  assert.doesNotMatch(nodes.get("#yearList").innerHTML, /data-exam-id|data-course-toggle/);
  assert.equal(nodes.get("#yearTitle").textContent, "全部复习句子");
});

test("round badges count the entire continuous library and promotion retains original chapters", () => {
  const { app, context, nodes } = continuousFixture();
  const buttons = Array.from({ length: 4 }, (_, index) => ({ dataset: { reviewRound: String(index + 1) },
    classList: { toggle() {} }, setAttribute() {}, innerHTML: "" }));
  vm.runInContext("els.reviewRoundButtons", context).push(...buttons);
  app.renderReviewRounds();
  assert.match(buttons[0].innerHTML, /<small>4<\/small>/);
  assert.match(buttons[1].innerHTML, /<small>1<\/small>/);
  const original = plain(app.state.library[`${baseKey}::review-chapter-2`]);
  app.advanceTermToNextRound("year-test", "card-test", "term-0");
  app.state.reviewRound = 2;
  app.renderContent();
  assert.equal(app.continuousReviewCards().length, 2);
  assert.doesNotMatch(nodes.get("#content").innerHTML, /Gamma follows/);
  assert.deepEqual(plain(app.state.library[`${baseKey}::review-chapter-2`]), original);
  assert.deepEqual(plain(app.state.library[baseKey]), oldItem);
});

test("search spans every file and switching chapters restores the normal year navigation", () => {
  const { app, nodes } = continuousFixture();
  app.state.query = "gamma";
  app.renderContent();
  assert.match(nodes.get("#content").innerHTML, /伽马接着出现/);
  assert.doesNotMatch(nodes.get("#content").innerHTML, /另一个完整句子/);
  assert.match(nodes.get("#content").innerHTML, /1 \/ 1/);
  app.switchReviewChapter(2);
  assert.equal(nodes.get("#studyMode").hidden, false);
  assert.match(nodes.get("#yearList").innerHTML, /data-exam-id/);
  assert.equal(app.itemsForChapter(4).length, 4);
});

test("mobile chapter four only removes the explicitly checked word and preserves the copied source", () => {
  const { app, nodes, mutations } = continuousFixture({ touch: true });
  const eventTarget = { closest: (selector) => selector === ".term-row[data-term-id], .cloze-table-row[data-term-id]"
    ? { dataset: { examId: "year-test", cardId: "card-test", termId: "term-0" }, classList: { contains: () => false } } : null };
  app.bindEvents();
  nodes.get("#content").listeners.click({ target: eventTarget });
  assert.equal(app.itemsForChapter(4).length, 4);
  assert.equal(mutations.length, 0);
  app.toggleTerm("year-test", "card-test", "term-0");
  assert.equal(app.itemsForChapter(4).length, 3);
  assert.equal(app.itemsForChapter(2).length, 1);
  assert.deepEqual(plain(app.state.library[baseKey]), oldItem);
});

test("empty chapter four remains in continuous review instead of revealing the full training corpus", () => {
  const { app, nodes } = appFixture();
  app.switchReviewChapter(4);
  assert.equal(app.state.mode, "review");
  assert.equal(app.continuousReviewCards().length, 0);
  assert.doesNotMatch(nodes.get("#content").innerHTML, /An |start-selection/);
});

test("chapter three round one lists all copied items across years and stays independent of chapter four", () => {
  const { app, nodes } = continuousFixture({ chapter: 3 });
  assert.equal(app.state.mode, "review");
  assert.equal(app.state.reviewRound, 1);
  assert.equal(app.continuousReviewCards().length, 3);
  assert.match(nodes.get("#modeLabel").textContent, /篇章 3 · 连续复习/);
  assert.match(nodes.get("#statsStrip").innerHTML, /<strong>3<\/strong><span>总句子/);
  assert.match(nodes.get("#yearList").innerHTML, /全部内容<\/strong><span>4/);
  assert.doesNotMatch(nodes.get("#yearList").innerHTML, /data-exam-id/);
  assert.match(nodes.get("#content").innerHTML, /3 \/ 3/);
  app.switchReviewChapter(4);
  assert.equal(app.continuousReviewCards().length, 0);
  assert.equal(app.itemsForChapter(3).length, 4);
  assert.match(nodes.get("#yearList").innerHTML, /全部内容<\/strong><span>0/);
  app.switchReviewChapter(3);
  assert.equal(app.continuousReviewCards().length, 3);
  assert.equal(app.itemsForChapter(2).length, 1);
});

test("signed-out continuous review has a working login entry instead of suggesting data loss", () => {
  const { app, context, nodes } = appFixture();
  app.state.syncConfigured = true;
  let loginCalls = 0;
  context.window.ClozeCloudSync.login = () => { loginCalls += 1; };
  app.bindEvents();
  app.switchReviewChapter(3);
  assert.match(nodes.get("#content").innerHTML, /云同步未登录/);
  assert.match(nodes.get("#content").innerHTML, /data-action="sign-in-sync"/);
  assert.doesNotMatch(nodes.get("#content").innerHTML, /还没有内容|start-selection/);
  nodes.get("#content").listeners.click({ target: {
    closest: (selector) => selector === "[data-action='sign-in-sync']" ? {} : null,
  } });
  assert.equal(loginCalls, 1);
  app.state.authSession = { token: "test" };
  app.renderContent();
  assert.doesNotMatch(nodes.get("#content").innerHTML, /sign-in-sync/);
});
