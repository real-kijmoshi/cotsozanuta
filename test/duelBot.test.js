const test=require("node:test");
const assert=require("node:assert/strict");
const {plan,LEVELS,normLevel}=require("../src/duelBot");
const cfg={stepMs:3000,steps:10,limitMs:40000},lockMs=2500;
function seeded(seed){return()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296}}
function sample(level,lead=0,n=2000){
    const rng=seeded(7);const plans=Array.from({length:n},()=>plan({level,cfg,lockMs,lead,rng}));
    const hits=plans.filter(p=>p.hitAt!=null);
    return {plans,known:hits.length/n,avg:hits.reduce((a,p)=>a+p.hitAt,0)/hits.length};
}
test("bot plans stay inside the round and respect the wrong-guess lock",()=>{
    for(const level of Object.keys(LEVELS)) for(const p of sample(level).plans){
        if(p.hitAt!=null){assert.ok(p.hitAt>0&&p.hitAt<cfg.limitMs);for(const m of p.misses)assert.ok(p.hitAt-m>=lockMs,"hit inside lock")}
        for(const m of p.misses)assert.ok(m>0&&m<cfg.limitMs);
    }
});
test("harder bots know more songs and answer faster",()=>{
    const e=sample("latwy"),m=sample("sredni"),h=sample("trudny");
    assert.ok(e.known<m.known&&m.known<h.known);
    assert.ok(e.avg>m.avg&&m.avg>h.avg);
});
test("rubber band: a leading bot slows down, a trailing bot speeds up",()=>{
    assert.ok(sample("sredni",2).avg>sample("sredni",-2).avg);
    assert.ok(sample("sredni",2).known<sample("sredni",-2).known);
});
test("unknown level falls back to medium",()=>{assert.equal(normLevel("x"),"sredni");assert.equal(normLevel("__proto__"),"sredni")});

test("audio steps unlock before the previous clip runs out, so playback never stops", () => {
    const { stepStart } = require("../src/duelBot");
    const { STEPS, STEP_AT } = require("../src/audioClip");
    const cfg = { stepMs: 6000, steps: STEPS.length, stepAt: STEP_AT };
    for (let i = 1; i < STEPS.length; i++) {
        assert.ok(stepStart(cfg, i) <= STEPS[i - 1] - 800, "step " + i + " arrives with time to spare");
        assert.ok(stepStart(cfg, i) >= stepStart(cfg, i - 1), "steps stay in order");
    }
    assert.equal(stepStart({ stepMs: 3000 }, 4), 12000);
});
