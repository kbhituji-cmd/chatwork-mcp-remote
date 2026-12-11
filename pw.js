const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage();p.on('dialog',d=>d.accept());
await p.goto(process.argv[2]);await p.setInputFiles('#f',['a.bin','a.bin']);await p.click('#go');
await p.waitForFunction(()=>document.querySelectorAll('#log li').length===2,null,{timeout:15000});
console.log(await p.$$eval('#log li',l=>l.map(x=>x.textContent)));await p.screenshot({path:'shot.png'});await b.close();})();
