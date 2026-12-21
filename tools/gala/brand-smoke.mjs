import puppeteer from 'puppeteer-core'
import assert from 'node:assert/strict'
const browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const t=await browser.newPage()
 t.on('pageerror',console.error)
 await t.goto(process.argv[2]+'#brand')
 await t.waitForSelector('#panel .primary',{timeout:3000})
 await t.type('#panel .grid input','示例品牌')
 await t.evaluate(()=>{p.company='示例企业有限公司';draw()})
 await t.click('#panel .primary')
 await t.waitForSelector('#showFolder',{timeout:15000})
 await t.waitForFunction(()=>Array.from(document.querySelectorAll('video')).every(v=>v.readyState>=2),{timeout:5000})
 await t.waitForFunction(()=>document.querySelectorAll('video')[2].currentTime>14,{timeout:5000})
 console.log(await t.$$eval('video',vs=>vs.map(v=>[v.currentTime,v.duration,v.videoWidth])))
 assert.equal(await t.$$eval('video',vs=>vs.length),3)
 await t.evaluate(()=>api('rushes'))
 await t.click('#applyBrand')
 await t.waitForFunction(()=>document.querySelector('#msg').textContent.includes('已备份'),{timeout:5000})
 assert.equal(await t.evaluate(async()=> (await api('load','')).assets.length),8)
} finally {await browser.close()}
