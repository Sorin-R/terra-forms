// Run after generating the PHP and Node ZIPs. Only disposable loopback hosts are used.
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
const ids = []
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 90000 }).trim()
const base = 'http://127.0.0.1:14391',
  other = 'http://127.0.0.1:14392'
const primary = base + '/test-manage/maintain.php',
  second = base + '/test-payment/maintain.php'
const code = (name) =>
  strFromU8(unzipSync(readFileSync('test-results/' + name + '.zip'))['MAINTENANCE-CODE.txt']).trim()
const start = String.raw`
const fs=require('fs'),z=require('fflate')
const php=process.env.PHP_EXPORT
for(const name of php?['php-manage','php-payment']:['manage']){
  const root=php?'/var/www/':'/tmp/form/'
  for(const [file,b] of Object.entries(z.unzipSync(fs.readFileSync('/app/exports/'+name+'.zip')))){
    if(file.includes('..')||file.startsWith('/')||file.endsWith('.txt'))continue
    const dest=root+file.replace(/^public_html\//,'html/')
    fs.mkdirSync(require('path').dirname(dest),{recursive:true})
    fs.writeFileSync(dest,b)
  }
}
if(php){
 for(const form of ['manage','payment']){
   const dir='/var/www/terra-forms-private/test-'+form
   fs.writeFileSync(dir+'/config.php','<?php return [];')
   fs.writeFileSync(dir+'/activity.json',JSON.stringify({keep:true,rows:[{id:form==='manage'?'2210ac71':'902ae172',created:Date.now(),delivery:'email',sent:form==='manage',forwarded:false,details:'Synthetic '+form+' <img onerror=alert(1)>'}]}))
   if(form==='payment'){
    const id='7bcedafe-11ca-4b22-a965-14c37428f68f'
    fs.mkdirSync(dir+'/state',{recursive:true})
    fs.writeFileSync(dir+'/state/order-'+require('crypto').createHash('sha256').update(id).digest('hex')+'.json',JSON.stringify({[id]:{provider:'stripe',remote:'test',currency:'GBP',amount:'12.00',live:false,paid:true,hold:false,created:Math.floor(Date.now()/1000)}}))
   }
   require('child_process').execFileSync('php',['-r','require "handler.php"; foreach(array_merge(["activity.json"],glob("state/order-*.json")) as $f){savePrivate($f,json_decode(file_get_contents($f),true));}'],{cwd:dir})
 }
 fs.writeFileSync('/tmp/router.php','<?php $_SERVER["REMOTE_ADDR"]="127.0.0.1";require $_SERVER["DOCUMENT_ROOT"].$_SERVER["SCRIPT_NAME"];')
 require('child_process').execFileSync('php',['-S','0.0.0.0:3100','-t','/var/www/html','/tmp/router.php'],{stdio:'inherit'})
}else{
 fs.symlinkSync('/app/node_modules','/tmp/form/node_modules')
 import('/tmp/form/server.mjs')
}`
// Exercise upgrades in the disposable containers using each package's own encrypted storage.
function grants(mode, now) {
  const result = []
  result.push(docker('exec', '-w', '/var/www/terra-forms-private/test-payment', ids[0], 'php', '-r', `
    require "handler.php";
    $a=openRecord(file_get_contents("access.enc"),"access.enc");
    $g=&$a["grants"];
    if ("${mode}"==="legacy") {
      $id=array_key_first($g); $origin=$g[$id]["origin"];
      $g[$id]=["origin"=>$origin,"expires"=>${now}+600];
      $g["expired"]=["origin"=>$origin,"expires"=>${now}];
      $g["invalid"]=["origin"=>$origin];
    }
    if ("${mode}"==="aged") $g[array_key_first($g)]["connectedAt"]=${now}-400*86400;
    if ("${mode}"!=="read") savePrivate("access.enc",$a);
    echo json_encode(array_values($g));`))
  result.push(docker('exec', '-w', '/tmp/form', ids[1], 'node', '--input-type=module', '-e', `
    import {decrypt,encrypt} from './access.mjs'
    import fs from 'node:fs'
    const path='manager/access.enc', a=decrypt(fs.readFileSync(path,'utf8'),'access')
    const g=a.grants, id=Object.keys(g)[0]
    if ('${mode}'==='legacy') {
      const origin=g[id].origin
      g[id]={origin,expires:${now}+600}
      g.expired={origin,expires:${now}}
      g.invalid={origin}
    }
    if ('${mode}'==='aged') g[id].connectedAt=${now}-400*86400
    if ('${mode}'!=='read') fs.writeFileSync(path,encrypt(a,'access'))
    console.log(JSON.stringify(Object.values(g)))`))
  return result.map(s => JSON.parse(s))
}
let browser
try {
  for (const php of [true, false]) {
    const id = docker(
      'run',
      '--rm',
      '--pull',
      'never',
      '-d',
      '--read-only',
      '--tmpfs',
      '/tmp',
      '--tmpfs',
      '/var/www',
      '-v',
      resolve('test-results') + ':/app/exports:ro',
      '-p',
      '127.0.0.1:' + (php ? 14391 : 14392) + ':3100',
      ...[
        'BIND=0.0.0.0',
        'PORT=3100',
        'SITE_ORIGIN=' + other,
        'MANAGER_ORIGIN=' + base,
        'SMTP_HOST=127.0.0.1',
        'SMTP_PORT=2525',
        'SMTP_USER=test',
        'SMTP_PASS=synthetic',
        'MAIL_TO=office@example.org',
        'SMTP_FROM=sender@example.org',
      ].flatMap((e) => ['-e', e]),
      'terra-forms-generator-' + (php ? 'php' : '') + 'checks:latest',
      'node',
      '-e',
      start,
    )
    ids.push(id)
  }
  for (const url of [primary, second, other + '/maintain']) {
    let up = false
    for (let tries = 0; tries < 42; tries++) {
      if (
        await fetch(url)
          .then(async (r) => {
            await r.text()
            return r.ok
          })
          .catch(() => false)
      ) {
        up = true
        break
      }
      await pause(300)
    }
    assert(up, url + ' did not start')
  }
  const owner = { email: 'admin@example.org', password: 'fixture-only-passphrase' }
  async function pair(url, name) {
    const send = async (data) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { Origin: new URL(url).origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...owner, ...data }),
      })
      assert.equal(response.status, 200)
      return response.json()
    }
    const auth = await send({ action: 'register', setup: code(name) })
    if (name !== 'php-manage') return (await send({ action: 'pairToken', code: auth.session })).pair
  }
  await pair(primary, 'php-manage')
  const otherKey = await pair(second, 'php-payment')
  const nodeKey = await pair(other + '/maintain', 'manage')
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1300, height: 1120 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route=>route.abort())
  let cancel = false
  page.on('dialog', (d) => cancel ? d.dismiss() : d.accept())
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const login = async () => {
    await page.goto(primary)
    await page.getByLabel('Administrator email').fill(owner.email)
    await page.locator('#pass').fill(owner.password)
    await click('Sign in')
    await page.getByText('Signed in.', { exact: true }).waitFor()
  }
  const link = async (url, key) => {
    await click('+ Link form')
    if (key === 'f'.repeat(32))
      await page.locator('#pair').screenshot({ path: 'test-results/pair36.png' })
    await page.locator('#address').fill(url)
    await page.locator('#otherCode').fill(key)
    await click('Verify and link')
  }
  await login()
  await link(second, 'f'.repeat(32))
  await page.getByText(/Check the other form/).waitFor()
  await click('Cancel')
  await link(second, otherKey)
  await page.getByText(second, { exact: true }).waitFor()
  await link(other + '/maintain', nodeKey)
  await page.getByText(other + '/maintain', { exact: true }).waitFor()
  const now = Math.floor(Date.now()/1000)
  for (const list of grants('read', now)) {
    assert.equal(list.length, 1)
    assert(Math.abs(list[0].connectedAt-now) < 60 && !('expires' in list[0]))
  }
  assert.equal(await page.getByText(/Connected since .*No expiry/).count(), 2)
  const file = docker('exec', ids[0], 'cat', '/var/www/terra-forms-private/test-manage/links.json')
  assert(
    !file.includes(code('php-payment')) &&
      !file.includes(code('manage')) &&
      !file.includes('maintain'),
  )
  await click('Lock')
  await page.locator('#access').waitFor()
  grants('legacy', now)
  await login()
  await page.getByText(other + '/maintain', { exact: true }).waitFor()
  for (const list of grants('read', now))
    assert.deepEqual(list,[{origin:base,connectedAt:now+600-90*86400}])
  await click('Lock')
  await page.locator('#access').waitFor()
  grants('aged', now)
  await login()
  await page.getByText(other + '/maintain', { exact: true }).waitFor()
  for (const list of grants('read', now))
    assert.deepEqual(list,[{origin:base,connectedAt:now-400*86400}])
  assert.equal(file,docker('exec', ids[0], 'cat', '/var/www/terra-forms-private/test-manage/links.json'))
  assert.equal(await page.getByText(/Connected since .*No expiry/).count(), 2)
  assert.equal(await page.locator('#results .tile').count(), 3)
  assert.equal(await page.locator('#problems').textContent(), '')
  await page.screenshot({ path: 'test-results/manager-desktop.png', fullPage: true })
  const { checkEmbed } = await import('./embed-ui.mjs')
  await checkEmbed(page, [primary, second, other + '/maintain'])
  await click('Submissions')
  assert.equal(await page.locator('#results .tile').count(), 2)
  await page.locator('#scope').selectOption(second)
  await click('View answers')
  await page.getByText('Synthetic payment <img onerror=alert(1)>').waitFor()
  assert.equal(await page.locator('#results img').count(), 0)
  await click('Delivery log')
  assert.equal(await page.locator('#results .warn').count(), 1)
  await click('All payments')
  await click('Open payments')
  await page.getByText('GBP 12.00', { exact: true }).waitFor()
  const download = page.waitForEvent('download')
  await click('Back up project')
  const project = JSON.parse(readFileSync(await (await download).path()))
  assert.equal(project.folder, 'test-payment')
  await click('Forms')
  await page.setViewportSize({ width: 375, height: 810 })
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({ path: 'test-results/manager-mobile.png', fullPage: true })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('Settings')
  const disconnect = page.locator('#retention .tile').filter({ hasText: second }).getByText('Disconnect')
  cancel = true
  await disconnect.click()
  assert.equal(grants('read', now)[0].length, 1)
  cancel = false
  await disconnect.click()
  await page.getByText('Form disconnected.').waitFor()
  assert.equal(grants('read', now)[0].length, 0)
  assert.equal(await page.locator('#results .tile').count(), 2)
  const check = await fetch(second)
  await check.text()
  assert(check.ok)
  assert.deepEqual(errors, [])
  console.log(
    'Multi-form dashboard passed with PHP and Node, legacy upgrade, 400-day links, encrypted vault, lock, activity, payment, backup and disconnect.',
  )
} finally {
  await browser?.close()
  for (const id of ids) if (/^[a-f0-9]{64}$/.test(id)) docker('stop', '-t', '1', id)
}
