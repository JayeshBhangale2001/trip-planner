import { expect, test, type Page } from '@playwright/test';
import { newDatabase, newRow, serializeDatabase } from '../src/app/mindspace/lib/database';
import { previewDatabaseBulkEdit, previewDatabaseBulkEdits } from '../src/app/mindspace/lib/database-bulk-edit';

async function setup(page: Page, mobile: boolean, community = false) {
  await page.setViewportSize(mobile ? {width:360,height:800} : {width:1440,height:1000});
  const db = newDatabase('Places'), title = db.properties[0]!.id;
  db.properties.push({id:'cost',name:'Cost',type:'number'}); db.properties.push({id:'note',name:'Note',type:'text'});
  if (community) db.views[0]!.layout = {engine:'community'};
  for (const [id,name,cost] of [['a','Srinagar',100],['b','Leh',40]] as const) {
    const row = newRow(db); row.id = id; row.values = {[title]:name,cost,note:`old-${id}`}; db.rows.push(row);
  }
  const original = serializeDatabase(db);
  let source = original, revision = 1, lose = false, reject = false;
  const writes: string[] = [], keys: string[] = [];
  const receipts = new Map<string,unknown>();
  await page.route('**/api/**', async route => {
    const req=route.request(),u=new URL(req.url()),p=u.pathname;
    if(p==='/api/auth/ready')return route.fulfill({json:{enabled:false,ready:false}});
    if(p==='/api/session')return route.fulfill({json:{name:'Test',isAdmin:true}});
    const vault={id:'test',name:'Explore',displayName:'Explore',revision};
    if(p==='/api/vaults')return route.fulfill({json:[{...vault,files:2}]});
    if(p==='/api/vault/snapshot')return route.fulfill({json:{...vault,files:[{path:'Welcome.md',text:'# Welcome',revision:1,kind:'file'},{path:'Places.database.json',text:source,revision,kind:'file'}]}});
    if(p==='/api/vault/changes')return route.fulfill({json:{revision,reset:false,files:[]}});
    if(p==='/api/databases/bulk-edits-preview') {
      const body=req.postDataJSON();
      try {
        const result=previewDatabaseBulkEdits(source,body.ids,body.edits,'2026-11-26T10:00:00Z');
        return route.fulfill({json:{...result,source:undefined,revision,operations:result.changed?[{kind:'update',path:'Places.database.json',text:result.source,expectedRevision:revision}]:[]}});
      } catch(e) {return route.fulfill({status:400,json:{title:(e as Error).message}});}
    }
    if(p==='/api/databases/bulk-preview') {
      const body=req.postDataJSON();
      try {
        const result=previewDatabaseBulkEdit(source,body.ids,body.property,body.text,'2026-11-26T10:00:00Z');
        return route.fulfill({json:{...result,source:undefined,revision,operations:result.changed?[{kind:'update',path:'Places.database.json',text:result.source,expectedRevision:revision}]:[]}});
      } catch(e) {return route.fulfill({status:400,json:{title:(e as Error).message}});}
    }
    if(p==='/api/vault/commands' && req.method()==='POST') {
      const body=req.postDataJSON(); keys.push(body.key);
      if(receipts.has(body.key))return route.fulfill({json:receipts.get(body.key)});
      if(reject || body.operations[0].expectedRevision!==revision)return route.fulfill({status:409,json:{title:'Revision changed. Nothing was written. Preview again.'}});
      source=body.operations[0].text; revision++; writes.push(source);
      const result={key:body.key,files:[{path:'Places.database.json',revision}],trash:[]};receipts.set(body.key,result);
      if(lose){lose=false;return route.fulfill({status:503,json:{title:'Response interrupted. Retry the same command.'}});}
      return route.fulfill({json:result});
    }
    if(p==='/api/vault/commands/undo') {
      if(reject)return route.fulfill({status:409,json:{title:'Revision changed. Nothing was written.'}});
      source=original; revision++; writes.push(source);
      return route.fulfill({json:{key:'undo-'+u.searchParams.get('key'),files:[{path:'Places.database.json',revision}]}});
    }
    if(p==='/api/vault/file' && req.method()==='GET')return route.fulfill({body:source,headers:{'Content-Type':'application/json','X-Revision':String(revision)}});
    if(p==='/api/vault/file')return route.fulfill({status:500,json:{title:'Unexpected single-file write'}});
    return route.fulfill({json:{}});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Use a server token',exact:true}).click();
  if(mobile){
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');await page.getByTestId('access-token').fill('test');await page.getByTestId('save-setup').click();await page.getByTestId('open-drawer').click();
  }else{await page.getByPlaceholder('Server token').fill('test');await page.getByRole('button',{name:'Open server vault',exact:true}).click();}
  await page.locator(`${mobile?'[data-testid="tree-item"]':'app-explorer [data-path]'}[data-path="Places.database.json"]`).click();
  await expect(page.getByTestId('file-mode-edit')).toBeVisible();
  await page.getByTestId('file-mode-edit').click();
  if(community){
    await expect(page.getByTestId('community-grid')).toBeVisible();
    await page.locator('.ag-center-cols-container .ag-row[row-id="a"]').waitFor();
    await page.locator('.ag-pinned-left-cols-container .ag-row[row-id="a"] input[type="checkbox"]').check();
    await page.locator('.ag-pinned-left-cols-container .ag-row[row-id="b"] input[type="checkbox"]').check();
  }else{
    await page.getByRole('checkbox',{name:'Select record Srinagar',exact:true}).check();await page.getByRole('checkbox',{name:'Select record Leh',exact:true}).check();
  }
  const panel=page.locator('app-database-bulk-edit');
  await panel.locator('summary').click();
  await panel.getByLabel('Bulk edit property',{exact:true}).selectOption('cost');
  return {panel,writes,keys,original,source:()=>source,lose:()=>{lose=true;},reject:()=>{reject=true;}};
}
for(const mobile of [false,true]) {
  for(const community of [false,true]) {
    test(`bulk edit validates previews retries and undoes ${community?'community':'native'} ${mobile?'phone':'desktop'}`,async({page})=>{
      const f=await setup(page,mobile,community),p=f.panel;
      await p.getByLabel('Bulk edit value',{exact:true}).fill('oops');
      await p.getByRole('button',{name:'Preview bulk edit',exact:true}).click();
      await expect(p.getByRole('alert')).toContainText('valid number');expect(f.writes).toEqual([]);
      await expect(p.getByLabel('Bulk edit value',{exact:true})).toHaveValue('oops');
      await p.getByLabel('Bulk edit value',{exact:true}).fill('25');
      await p.getByRole('button',{name:'Preview bulk edit',exact:true}).click();
      await expect(p.getByRole('region',{name:'Bulk edit preview'})).toContainText('2 of 2 records will change');expect(f.writes).toEqual([]);
      await p.locator('summary').evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:`../../docs/screenshots/database-bulk-preview-${community?'community':'native'}-${mobile?'mobile':'desktop'}.png`,fullPage:true});
      f.lose();await p.getByRole('button',{name:'Apply bulk edit',exact:true}).click();
      await expect(p.getByRole('alert')).toContainText('Response interrupted');
      await p.getByRole('button',{name:'Retry same bulk edit',exact:true}).click();
      await expect(p.getByRole('status')).toContainText('Updated 2 records');
      expect(f.keys).toHaveLength(2);expect(f.keys[0]).toBe(f.keys[1]);expect(f.writes).toHaveLength(1);
      expect(JSON.parse(f.source()).rows.map((r:{values:{cost:number}})=>r.values.cost)).toEqual([25,25]);
      await p.getByRole('button',{name:'Undo last bulk edit',exact:true}).click();
      await expect(p.getByRole('status')).toHaveText('Bulk edit undone.');expect(f.source()).toBe(f.original);
    });
  }
  test(`community filtering excludes hidden selected records ${mobile?'phone':'desktop'}`,async({page})=>{
    const f=await setup(page,mobile,true),p=f.panel;
    await page.locator('.ag-body-horizontal-scroll-viewport').evaluate(el=>el.scrollLeft=10000);
    await page.locator('.ag-header-cell[col-id="cost"] .ag-header-cell-filter-button').click();
    await page.locator('.ag-filter-body input').first().fill('100');
    await expect(p.locator('summary')).toContainText('(1)', { timeout: 30000 });
    await page.keyboard.press('Escape');
    await p.getByLabel('Bulk edit value',{exact:true}).fill('25');
    await p.getByRole('button',{name:'Preview bulk edit',exact:true}).click();
    await expect(p.getByRole('region',{name:'Bulk edit preview'})).toContainText('1 of 1 records will change');
    await p.getByRole('button',{name:'Apply bulk edit',exact:true}).click();
    await expect(p.getByRole('status')).toContainText('Updated 1 records');
    expect(JSON.parse(f.source()).rows.map((r:{values:{cost:number}})=>r.values.cost)).toEqual([25,40]);
  });
  test(`bulk edit stale revision retains inputs ${mobile?'phone':'desktop'}`,async({page})=>{
    const f=await setup(page,mobile),p=f.panel;
    await p.getByLabel('Bulk edit value',{exact:true}).fill('25');
    await p.getByRole('button',{name:'Preview bulk edit',exact:true}).click();
    await expect(p.getByRole('button',{name:'Apply bulk edit',exact:true})).toBeEnabled();
    f.reject();await p.getByRole('button',{name:'Apply bulk edit',exact:true}).click();
    await expect(p.getByRole('alert')).toContainText('Nothing was written');expect(f.writes).toEqual([]);
    await expect(p.getByLabel('Bulk edit value',{exact:true})).toHaveValue('25');
  });
}

test('multi-property bulk edit undoes and redoes as one cycle',async({page})=>{
  const f=await setup(page,false,false),p=f.panel;
  await p.getByLabel('Bulk edit value',{exact:true}).fill('25');
  await p.getByRole('button',{name:'Add another property',exact:true}).click();
  await p.getByLabel('Bulk edit property 2',{exact:true}).selectOption('note');
  await p.getByLabel('Bulk edit value 2',{exact:true}).fill('reviewed');
  await p.getByRole('button',{name:'Preview bulk edit',exact:true}).click();
  await expect(p.getByRole('region',{name:'Bulk edit preview'})).toContainText('2 of 2 records will change');
  await expect(p.getByRole('region',{name:'Bulk edit preview'})).toContainText('Cost');
  await expect(p.getByRole('region',{name:'Bulk edit preview'})).toContainText('Note');
  expect(f.writes).toEqual([]);
  await p.getByRole('button',{name:'Apply bulk edit',exact:true}).click();
  await expect(p.getByRole('status')).toContainText('Updated 2 records');
  expect(JSON.parse(f.source()).rows.map((r:{values:{cost:number,note:string}})=>[r.values.cost,r.values.note])).toEqual([[25,'reviewed'],[25,'reviewed']]);
  await p.getByRole('button',{name:'Undo last bulk edit',exact:true}).click();
  await expect(p.getByRole('status')).toHaveText('Bulk edit undone.');
  expect(f.source()).toBe(f.original);
  await p.getByRole('button',{name:'Redo bulk edit',exact:true}).click();
  await expect(p.getByRole('status')).toHaveText('Bulk edit redone.');
  expect(JSON.parse(f.source()).rows.map((r:{values:{cost:number,note:string}})=>[r.values.cost,r.values.note])).toEqual([[25,'reviewed'],[25,'reviewed']]);
  await p.getByRole('button',{name:'Undo last bulk edit',exact:true}).click();
  await expect(p.getByRole('status')).toHaveText('Bulk edit undone.');
  expect(f.source()).toBe(f.original);
});
