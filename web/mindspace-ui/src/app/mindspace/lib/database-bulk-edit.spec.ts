import { describe, expect, it } from 'vitest';
import { bulkEditable, previewDatabaseBulkEdit, previewDatabaseBulkEdits } from './database-bulk-edit';
import { parseDatabase, type Database, type PropertyType } from './database';

const now = '2026-11-26T10:00:00Z';
function source(type: PropertyType = 'number') {
  const db: Database = { version: 1, name: 'Places', properties: [
    {id:'name',name:'Name',type:'title'}, {id:'value',name:'Value',type,options:['A','B']},
  ], rows: ['a','b','c'].map(id => ({id,values:{name:id,value:1},created:'2026-01-01',updated:'2026-01-01'})),
  views:[{id:'v',name:'Table',type:'table',filters:[],sorts:[],filterMode:'and'}], templates:[] };
  return JSON.stringify(db);
}
describe('validated bulk updates', () => {
  it('previews typed selected IDs without mutating the source, preserving unrelated rows and identity', () => {
    const original = source();
    const result = previewDatabaseBulkEdit(original,['b','a'],'value','25',now);
    const next = parseDatabase(result.source);
    expect(result.changed).toBe(2);
    expect(result.samples.map(s => s.id)).toEqual(['a','b']);
    expect(next.rows[0]!.values['value']).toBe(25);
    expect(next.rows[0]!.created).toBe('2026-01-01');
    expect(next.rows[0]!.updated).toBe(now);
    expect(next.rows[2]!.values['value']).toBe(1);
    expect(next.rows[2]!.updated).toBe('2026-01-01');
    expect(parseDatabase(original).rows[0]!.values['value']).toBe(1);
  });
  it('keeps exact bytes and timestamps for a no-op', () => {
    const original = source();
    expect(previewDatabaseBulkEdit(original,['a'],'value','1',now)).toMatchObject({source:original,changed:0,samples:[]});
  });
  it.each([[], ['a','a'], ['missing'], [...Array(501)].map((_,i)=>String(i))])('rejects invalid selections %j', ids => {
    expect(()=>previewDatabaseBulkEdit(source(),ids,'value','2',now)).toThrow();
  });
  it.each(['formula','rollup','relation','files','document','button','created','updated','id'] as PropertyType[])('excludes %s', type => {
    expect(bulkEditable({id:'v',name:'V',type})).toBe(false);
    expect(()=>previewDatabaseBulkEdit(source(type),['a'],'value','x',now)).toThrow(/writable/);
  });
  it.each([
    ['number','NaN'],['number','Infinity'],['checkbox','maybe'],['date','2026-02-30'],
    ['date','yesterday'],['select','C'],['status','C'],['multi-select','A,C'],
  ] as [PropertyType,string][])('rejects invalid %s input %s', (type,text) => {
    expect(()=>previewDatabaseBulkEdit(source(type),['a'],'value',text,now)).toThrow();
  });
  it.each([
    ['number','',null], ['checkbox',' false ',false],['checkbox','yes',true], ['multi-select','A, B',['A','B']],['date','2026-02-28','2026-02-28'],
  ] as [PropertyType,string,unknown][])('converts %s input %s', (type,text,value) => {
    expect(previewDatabaseBulkEdit(source(type),['a'],'value',text,now).value).toEqual(value);
  });
  it('rejects an empty title and excessive input before producing changes', () => {
    expect(()=>previewDatabaseBulkEdit(source(),['a'],'name',' ',now)).toThrow(/required/);
    expect(()=>previewDatabaseBulkEdit(source(),['a'],'value','1'.repeat(10001),now)).toThrow(/10,000/);
  });
  it('returns at most 20 samples but updates every selected row', () => {
    const db = parseDatabase(source());
    db.rows = Array.from({length:25},(_,i)=>({...db.rows[0]!,id:String(i)}));
    const result = previewDatabaseBulkEdit(JSON.stringify(db),db.rows.map(r=>r.id),'value','2',now);
    expect(result.samples).toHaveLength(20); expect(result.changed).toBe(25);
  });
});

describe('multi-property bulk updates', () => {
  function multiSource() {
    const db: Database = { version: 1, name: 'Places', properties: [
      {id:'name',name:'Name',type:'title'}, {id:'value',name:'Value',type:'number'}, {id:'note',name:'Note',type:'text'}, {id:'status',name:'Status',type:'select',options:['A','B']},
    ], rows: ['a','b','c'].map(id => ({id,values:{name:id,value:1,note:'old',status:'A'},created:'2026-01-01',updated:'2026-01-01'})),
    views:[{id:'v',name:'Table',type:'table',filters:[],sorts:[],filterMode:'and'}], templates:[] };
    return JSON.stringify(db);
  }
  it('applies up to ten properties atomically to selected rows only', () => {
    const original = multiSource();
    const result = previewDatabaseBulkEdits(original,['b','a'],[{propertyId:'value',text:'25'},{propertyId:'note',text:'reviewed'},{propertyId:'status',text:'B'}],now);
    const next = parseDatabase(result.source);
    expect(result.changed).toBe(2);
    expect(result.edits).toEqual([
      {propertyId:'value',property:'Value',value:25},
      {propertyId:'note',property:'Note',value:'reviewed'},
      {propertyId:'status',property:'Status',value:'B'},
    ]);
    expect(result.samples.map(s => s.id)).toEqual(['a','b']);
    expect(result.samples[0]!.changes).toEqual([
      {propertyId:'value',property:'Value',before:1,after:25},
      {propertyId:'note',property:'Note',before:'old',after:'reviewed'},
      {propertyId:'status',property:'Status',before:'A',after:'B'},
    ]);
    expect(next.rows[0]!.values).toMatchObject({value:25,note:'reviewed',status:'B'});
    expect(next.rows[0]!.updated).toBe(now);
    expect(next.rows[2]!.values).toMatchObject({value:1,note:'old',status:'A'});
    expect(next.rows[2]!.updated).toBe('2026-01-01');
    expect(parseDatabase(original).rows[0]!.values['value']).toBe(1);
  });
  it('validates every edit before producing any change', () => {
    expect(()=>previewDatabaseBulkEdits(multiSource(),['a'],[{propertyId:'value',text:'25'},{propertyId:'status',text:'C'}],now)).toThrow(/options/);
    expect(()=>previewDatabaseBulkEdits(multiSource(),['a'],[{propertyId:'note',text:'ok'},{propertyId:'value',text:'NaN'}],now)).toThrow();
  });
  it('rejects empty, duplicate and oversized edit sets', () => {
    expect(()=>previewDatabaseBulkEdits(multiSource(),['a'],[],now)).toThrow(/1–10/);
    expect(()=>previewDatabaseBulkEdits(multiSource(),['a'],[{propertyId:'value',text:'1'},{propertyId:'value',text:'2'}],now)).toThrow(/once/);
    expect(()=>previewDatabaseBulkEdits(multiSource(),['a'],Array.from({length:11},(_,i)=>({propertyId:'value'+i,text:'1'})),now)).toThrow(/1–10/);
    expect(()=>previewDatabaseBulkEdits(multiSource(),['missing'],[{propertyId:'value',text:'2'}],now)).toThrow(/no longer exists/);
  });
  it('keeps exact bytes for a multi-property no-op and counts a row once when only one property changes', () => {
    const original = multiSource();
    expect(previewDatabaseBulkEdits(original,['a'],[{propertyId:'value',text:'1'},{propertyId:'note',text:'old'}],now)).toMatchObject({source:original,changed:0,samples:[]});
    const partial = previewDatabaseBulkEdits(original,['a','b'],[{propertyId:'value',text:'1'},{propertyId:'note',text:'new'}],now);
    expect(partial.changed).toBe(2);
    expect(partial.samples[0]!.changes).toEqual([{propertyId:'note',property:'Note',before:'old',after:'new'}]);
    const next = parseDatabase(partial.source);
    expect(next.rows[0]!.values['value']).toBe(1);
    expect(next.rows[0]!.updated).toBe(now);
  });
});
