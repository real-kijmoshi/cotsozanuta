const { test } = require("@playwright/test");
test("DEBUG autocomplete events",async({page})=>{
  page.on('console',m=>console.log('CONSOLE',m.type(),m.text()));
  page.on('request',r=>{if(r.url().includes('autocomplete'))console.log('REQ',r.url())});
  await page.addInitScript(()=>{window.__log=[];document.addEventListener('DOMContentLoaded',()=>{const i=document.getElementById('song-input');['focus','blur','input','compositionstart','compositionend','keydown','beforeinput'].forEach(e=>i.addEventListener(e,ev=>window.__log.push(performance.now().toFixed(0)+' '+e+' v='+i.value+' comp='+ev.isComposing+' ae='+(document.activeElement&&document.activeElement.id))))})});
  await page.goto("/");
  await page.locator('#type-switch button[data-type="lyrics"]').click();
  await page.locator('.mode-card[data-mode="daily"]').click();
  const input=page.getByRole("combobox",{name:"Nazwa piosenki"});
  await input.fill("Test Track 2");
  await page.waitForTimeout(1500);
  console.log('LOG\n'+(await page.evaluate(()=>window.__log.join('\n'))));
  console.log('STATE',await page.evaluate(()=>JSON.stringify({ae:document.activeElement&&document.activeElement.id,ac:document.getElementById('ac-list').outerHTML.slice(0,300),dis:document.getElementById('song-input').disabled,fb:document.getElementById('feedback').textContent})));
});
