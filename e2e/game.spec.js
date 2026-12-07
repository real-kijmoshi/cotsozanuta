const {test,expect}=require("@playwright/test");
test("home Daily CTA and text gameplay, accessible answer field",async({page})=>{
    await page.goto("/");
    await expect(page.locator("#mode-cards .mode-card").first()).toHaveAttribute("data-mode","daily");
    await page.locator('#type-switch button[data-type="lyrics"]').click();
    await page.locator('.mode-card[data-mode="daily"]').click();
    const input=page.getByRole("combobox",{name:"Nazwa piosenki"});
    await expect(input).toBeVisible();
    await input.fill("Test Track 1");
    await expect(page.getByRole("option").first()).toBeVisible();
    await page.getByRole("option").first().click();
    await expect(page.locator("#song-input")).toBeDisabled();
    await expect(page.locator("#answer-reveal")).toBeVisible();
});
test("public routes render without horizontal viewport overflow",async({page})=>{
    for(const path of ["/","/ranking","/discografia","/ligi","/pojedynek","/regulamin","/polityka-prywatnosci","/admin","/admin/stats","/scheduled-maintenance","/u/not-a-user","/unknown-fixture"]){
        await page.goto(path);
        await expect(page.locator("body")).toBeVisible();
        const layout=await page.evaluate(()=>({width:document.documentElement.scrollWidth-window.innerWidth,offenders:[...document.querySelectorAll("body *")].filter(el=>el.getBoundingClientRect().right>window.innerWidth+2 && el.getBoundingClientRect().width>0).slice(0,12).map(el=>el.tagName+"#"+el.id+"."+String(el.className).slice(0,80))}));
        expect(layout.width,path+" "+layout.offenders.join(", ")).toBeLessThanOrEqual(2);
    }
});
test("two isolated browser contexts join the same private duel",async({browser,baseURL})=>{
    const a=await browser.newContext({baseURL}),b=await browser.newContext({baseURL});
    try{
        await a.request.get("/api/auth/me");await b.request.get("/api/auth/me");
        const create=await a.request.post("/api/duels",{data:{type:"tekst",name:"FixtureA"}});expect(create.ok()).toBeTruthy();
        const {code,token}=await create.json();
        const join=await b.request.post("/api/duels/"+code+"/join",{data:{name:"FixtureB"}});expect(join.ok()).toBeTruthy();
        const p=await a.newPage(),q=await b.newPage();
        await Promise.all([p.goto("/d/"+code),q.goto("/d/"+code)]);
        await expect(p.locator("#v-lobby")).toHaveClass(/show/);await expect(q.locator("#v-lobby")).toHaveClass(/show/);
        expect((await b.request.post("/api/duels/"+code+"/ready",{data:{token}})).status()).toBe(403);
        const errs=[];for(const pg of [p,q]){pg.on("pageerror",e=>errs.push(e.message));pg.on("console",m=>{if(m.type()==="error")errs.push(m.text())})}
        const sent=[];for(const [n,pg] of [["p",p],["q",q]])pg.on("response",r=>{if(/\/ready$/.test(r.url()))sent.push(n+":"+r.status()+":"+(r.request().postData()||"").replace(/"token":"[^"]*",?/,""))});
        const clicks=[];for(const [n,pg] of [["p",p],["q",q]])await pg.evaluate(()=>{window.__clk=[];document.addEventListener("click",e=>window.__clk.push((e.target.id||e.target.tagName)+"@"+Math.round(e.clientY)),true)});
        // One after the other: headless WebKit can drop one of two clicks fired at the same instant in two windows
        // (the page then gets no click event at all), which says nothing about the game.
        await p.locator("#ready-btn").click();await expect(p.locator("#ready-btn")).toHaveText(/czekam/);
        await q.locator("#ready-btn").click();
        await expect(p.locator("#v-match")).toHaveClass(/show/,{timeout:8000}).catch(async e=>{
            const room=await (await a.request.get("/api/duels/"+code)).json().catch(()=>null);
            const views=await Promise.all([p,q].map(pg=>pg.evaluate(()=>[...document.querySelectorAll(".view.show")].map(v=>v.id).join(",")+" ready-btn="+document.getElementById("ready-btn").textContent)));
            throw new Error(e.message+"\nDIAG room="+JSON.stringify(room&&{status:room.status,players:(room.players||[]).map(x=>({ready:x.ready,connected:x.connected}))})+" views="+views.join(" | ")+" errors="+JSON.stringify(errs)+" sent="+JSON.stringify(sent)+" clicks="+JSON.stringify(await Promise.all([p,q].map(pg=>pg.evaluate(()=>window.__clk.join(",")+" btnY="+Math.round(document.getElementById("ready-btn").getBoundingClientRect().top))))));
        });
        expect(errs).toEqual([]);await expect(q.locator("#v-match")).toHaveClass(/show/);
        await expect(p.locator("#guess")).toBeVisible();await expect(q.locator("#guess")).toBeVisible();
    } finally {await a.close();await b.close()}
});

test("Daily Audio unlock waits for server and recovers from failed request",async({page})=>{
    await page.goto("/");
    await page.locator('#type-switch button[data-type="audio"]').click();
    await page.locator('.mode-card[data-mode="daily"]').click();
    const reveal=page.locator("#reveal-btn"),audio=page.locator("#audio-player");
    await expect(reveal).toBeVisible();
    await expect(audio).toHaveAttribute("src",/step=0$/);
    expect((await page.request.post("/fixture-fail-next-daily-reveal")).status()).toBe(204);
    const failed=page.waitForResponse(r=>r.url().endsWith("/api/daily/reveal")&&r.request().method()==="POST");
    await reveal.click();
    expect((await failed).status()).toBe(503);
    await expect(audio).toHaveAttribute("src",/step=0$/);
    await expect(reveal).toBeEnabled();
    await reveal.click();
    await expect(audio).toHaveAttribute("src",/step=1$/);
    await expect(reveal).toContainText("1");
});

test("autocomplete clears old choices and supports keyboard selection",async({page})=>{
    await page.goto("/");
    await page.locator('#type-switch button[data-type="lyrics"]').click();
    await page.locator('.mode-card[data-mode="daily"]').click();
    const input=page.getByRole("combobox",{name:"Nazwa piosenki"});
    await input.fill("Test Track 2");
    await expect(page.getByRole("option").first()).toBeVisible();
    await input.fill("T");
    await expect(input).toHaveAttribute("aria-expanded","false");
    await expect(page.getByRole("option")).toHaveCount(0);
    await input.fill("Test Track 1");
    await expect(page.getByRole("option").first()).toBeVisible();
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-activedescendant",/song-option-/);
    await input.press("Enter");
    await expect(page.locator("#song-input")).toBeDisabled();
    await expect(page.locator("#answer-reveal")).toBeVisible();
});

test("alone in 1 vs 1: a bot offer appears instead of an endless queue",async({page})=>{
    await page.goto("/pojedynek");
    await page.evaluate(()=>localStorage.setItem("czs_duel_lvl","trudny"));
    await page.reload();
    await page.locator('#type-seg button[data-t="tekst"]').click();
    await page.locator("#quick-btn").click();
    await expect(page.locator("#lobby-searching")).toBeVisible();
    await expect(page.locator("#bot-offer")).toBeVisible({timeout:12000});
    await expect(page.locator("#bot-offer-text")).toContainText("Bot Mikser");
    await page.locator("#bot-now").click();
    await expect(page.locator("#v-match")).toHaveClass(/show/);
    await expect(page.locator("#pl-opp")).toContainText("Bot Mikser");
    await expect(page.locator("#pl-opp .botbadge")).toBeVisible();
    await expect(page.locator("#guess")).toBeVisible({timeout:8000});
    await expect(page.locator("#stage .word")).toBeVisible();
});

test("bot cards start a practice match right away",async({page})=>{
    await page.goto("/pojedynek");
    await page.locator('#bot-pick button[data-l="latwy"]').click();
    await expect(page.locator("#v-match")).toHaveClass(/show/);
    await expect(page.locator("#pl-opp")).toContainText("Bot Kaseta");
    await expect(page.locator("#pl-opp .botbadge")).toBeVisible();
    // once the round runs, nothing (like the mobile tab bar) may sit on top of the answer field
    await expect(page.locator("#guess")).toBeEnabled({timeout:10000});
    const onTop=()=>page.evaluate(()=>{const i=document.getElementById("guess");const r=i.getBoundingClientRect();
        if(!r.width||r.bottom>innerHeight)return "offscreen";const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return t===i||i.contains(t)?"ok":(t&&(t.id||t.className)||"none")});
    await expect.poll(onTop).toBe("ok");
});

test("audio duel: the song plays as one continuous take, never restarting", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "headless WebKit audio playback is unreliable");
    test.setTimeout(40000);
    await page.goto("/pojedynek");
    await expect(page.locator('#type-seg button[data-t="audio"]')).toHaveClass(/active/); // audio is the default
    await page.locator('#bot-pick button[data-l="latwy"]').click();             // the tap also unlocks sound
    await expect(page.locator("#ap")).toBeVisible({ timeout: 15000 });
    const pos = () => page.evaluate(() => Number(document.getElementById("ap")?.getAttribute("aria-valuenow") || 0));
    await expect.poll(pos, { timeout: 5000 }).toBeGreaterThan(0.2);
    const seen = [];
    for (let i = 0; i < 24; i++) { seen.push(await pos()); await page.waitForTimeout(150); }
    for (let i = 1; i < seen.length; i++) expect(seen[i], "playhead went back: " + seen.join(" ")).toBeGreaterThanOrEqual(seen[i - 1] - 0.05);
    expect(seen.at(-1), "kept playing past the first fragments: " + seen.join(" ")).toBeGreaterThan(2.6);
});

test("endless: hits build a streak and the next song comes on by itself", async ({ page }) => {
    const nextSong = () => page.waitForResponse(r => /\/api\/game\/endless/.test(r.url())).then(r => r.json());
    await page.goto("/");
    await page.locator('#type-switch button[data-type="lyrics"]').click().catch(() => {});
    let song = nextSong();
    await page.locator('.mode-card[data-mode="endless"]').click();
    for (let k = 1; k <= 2; k++) {
        const cur = await song;
        await expect(page.locator("#song-input")).toBeEnabled({ timeout: 10000 });
        await page.locator("#song-input").fill(cur.title);
        song = nextSong();
        await page.locator('#ac-list li[data-id="' + cur.songId + '"]').first().click();
        await expect(page.locator("#gt-label")).toContainText("seria " + k);
        await expect(page.locator("#next-btn")).toHaveClass(/auto/);
        await expect(page.locator("#song-input")).toBeEnabled({ timeout: 8000 });            // moved on without a click
    }
    await page.locator("#giveup-btn").click();
    await expect(page.locator("#feedback")).toContainText("seria przerwana na 2");
    await expect(page.locator("#gt-label")).not.toContainText("seria");
});
test("arcade 3 lives: a hit scores, picking with Enter moves on, three misses end the run with a record", async ({ page }) => {
    const nextSong = () => page.waitForResponse(r => /\/api\/game\/endless/.test(r.url())).then(r => r.json());
    await page.goto("/");
    await page.locator('#type-switch button[data-type="lyrics"]').click().catch(() => {});
    await page.locator("#arcade-card").click();
    let song = nextSong();
    await page.locator('.arc-mode[data-mode="lives"]').click();
    const input = page.locator("#song-input");
    let cur = await song;
    await expect(input).toBeEnabled({ timeout: 10000 });
    await input.fill(cur.title);
    await expect(page.locator('#ac-list li[data-id="' + cur.songId + '"]').first()).toBeVisible();
    song = nextSong();
    await input.press("Enter");                                                   // Enter must not cancel the auto-next
    await expect(page.locator("#ah-score-val")).toHaveText("1");
    cur = await song;
    await expect(input).toBeEnabled({ timeout: 8000 });
    const wrong = cur.title === "Test Track 1" ? "Test Track 2" : "Test Track 1";
    for (let k = 3; k >= 1; k--) {
        await expect(page.locator("#arc-hud .ah-heart:not(.gone)")).toHaveCount(k);
        await input.fill(wrong);
        await page.locator("#ac-list li[data-id]").filter({ hasText: wrong }).first().click();
    }
    await expect(page.locator("#arc-end")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("#arc-pb")).toContainText("rekord", { timeout: 5000 });
    await page.locator("#arc-menu").click();
    await expect(page.locator("#splash")).toBeVisible();
    await expect(page.locator("#arc-hud")).toBeHidden();
});
