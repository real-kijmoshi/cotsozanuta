const {test,expect}=require("@playwright/test");
const {AxeBuilder}=require("@axe-core/playwright");
test("fixture accessibility and navigation performance audit",async({page},info)=>{
    test.skip(info.project.name!=="chromium-desktop","single desktop audit; browser interaction tests run on all projects");
    await page.emulateMedia({reducedMotion:"reduce"});
    const results=[];
    for(const path of ["/","/ranking","/discografia","/ligi","/pojedynek","/regulamin","/polityka-prywatnosci"]){
        await page.goto(path,{waitUntil:"load"});
        if(path==="/ligi")await expect(page.locator("#g-reg")).toBeVisible();
        const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
        const nav=await page.evaluate(()=>{const n=performance.getEntriesByType("navigation")[0];return {domContentLoadedMs:Math.round(n.domContentLoadedEventEnd),loadMs:Math.round(n.loadEventEnd),transferBytes:n.transferSize,resourceCount:performance.getEntriesByType("resource").length}});
        const violations=axe.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>n.target),details:v.nodes.map(n=>n.failureSummary)}));
        results.push({path,violations,nav});
        console.log("AUDIT "+JSON.stringify({path,violations:violations.map(v=>[v.id,v.impact,v.nodes.length]),nav}));
        if(violations.length)console.log("AUDIT_SELECTORS "+JSON.stringify({path,violations}));
    }
    await info.attach("fixture-audit.json",{body:JSON.stringify(results,null,2),contentType:"application/json"});
    // Fixture gate only: this is not full WCAG certification.
    expect(results).toHaveLength(7);
    expect(results.flatMap(r=>r.violations.map(v=>({path:r.path,...v})))).toEqual([]);
});
