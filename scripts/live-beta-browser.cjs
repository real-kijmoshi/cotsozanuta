const {chromium,webkit,devices}=require("playwright");
const AxeBuilder=require("@axe-core/playwright").default;
(async()=>{
for(const [name,engine,settings] of [["desktop",chromium,devices["Desktop Chrome"]],["mobile-webkit",webkit,devices["iPhone 13"]]]){
 let browser;
 try{
 browser=await engine.launch();const context=await browser.newContext({...settings,baseURL:"https://beta.cotsozanuta.pl",reducedMotion:"reduce"});
 const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(String(e).slice(0,200)));
 for(const path of ["/","/ranking","/discografia","/ligi","/pojedynek"]){
  errors.length=0;try{
   const r=await page.goto(path,{waitUntil:"domcontentloaded",timeout:20000});await page.waitForTimeout(600);
   const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,title:document.title,main:document.body.innerText.slice(0,160)}));
   const a=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
   console.log("BROWSER "+JSON.stringify({name,path,status:r.status(),layout,errors:[...errors],axe:a.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.length}))}));
  }catch(e){console.log("BROWSER "+JSON.stringify({name,path,error:String(e).slice(0,300)}))}
 }
 await page.goto("/");
 try{
   await page.locator('#type-switch button[data-type="lyrics"]').click({timeout:5000});
   await page.locator('.mode-card[data-mode="daily"]').click({timeout:5000});
   const input=page.getByRole("combobox",{name:"Nazwa piosenki"});
   await input.waitFor({state:"visible",timeout:12000});
   await input.fill("ot");
   await page.getByRole("option").first().waitFor({state:"visible",timeout:8000});
   console.log("GAME "+JSON.stringify({name,dailyText:"loaded",autocomplete:"visible",count:await page.getByRole("option").count()}));
 }catch(e){console.log("GAME "+JSON.stringify({name,error:String(e).slice(0,400)}))}
 await context.close();
 }catch(e){console.log("BROWSER "+JSON.stringify({name,error:String(e)}))}finally{await browser?.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
