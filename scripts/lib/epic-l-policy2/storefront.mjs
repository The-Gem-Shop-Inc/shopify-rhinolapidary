// Local OS 2.0 adapter. Resolve real JSON section order, layout, settings and snippets.
// Stand in for Shopify drops, CDN media, forms and server-only tags. Never send a form.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Liquid} from 'liquidjs';
import journey from '../../../data/epic-l-policy2-b11f1-journey.json' with {type:'json'};
import proposal from '../../../data/epic-l-policy2-storefront-proposal.json' with {type:'json'};

const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const locale = json('locales/en.default.json');
const menus = json('data/global-navigation-ia.json').menus;
const settings = json('config/settings_data.json').current;
const font = {family:'system-ui', fallback_families:'sans-serif', style:'normal', 'system?':true};
settings.type_body_font = {...font, weight:400};
settings.type_header_font = {...font, weight:500};
settings.color_schemes = Object.entries(settings.color_schemes).map(([id, {settings}]) => {
  for (const [key, hex] of Object.entries(settings)) {
    if (!/^#[\da-f]{6}$/i.test(hex)) continue;
    const [red, green, blue] = hex.slice(1).match(/../g).map(byte => parseInt(byte,16));
    settings[key] = {red,green,blue,rgb:[red,green,blue].join(','),toString:()=>hex};
  }
  return {id,settings};
});

function tags(source) {
  return source.replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g,'')
    .replace(/{%-?\s*(style|javascript)\s*-?%}/g,(_,tag)=>tag==='style'?'<style>':'<script>')
    .replace(/{%-?\s*end(style|javascript)\s*-?%}/g,(_,tag)=>tag==='style'?'</style>':'</script>')
    .replace(/{%-?\s*form 'contact'.*?%}/g,'<form id="ContactForm" class="isolate" method="post">')
    .replace(/{%-?\s*form .*?%}/g,'<form method="post">')
    .replace(/{%-?\s*endform\s*-?%}/g,'</form>');
}
const engine = new Liquid({root:'snippets',extname:'.liquid',jsTruthy:false,cache:true});
const nativeFs=engine.options.fs;
engine.options.fs={...nativeFs,readFile:async path=>tags(await nativeFs.readFile(path))};
engine.registerFilter('t',key=>{
  const value=key.split('.').reduce((obj,part)=>obj?.[part],locale);
  if(key.startsWith('rhino.customer_service.')) assert.equal(typeof value,'string',key);
  return value ?? key;
});
engine.registerFilter('asset_url',file=>'/assets/'+file);
engine.registerFilter('inline_asset_content',file=>read('assets/'+file));
engine.registerFilter('stylesheet_tag',url=>'<link rel="stylesheet" href="'+url+'">');
engine.registerFilter('font_face',()=>'');
engine.registerFilter('color_brightness',c=>c.red);
engine.registerFilter('color_darken',()=>({red:160,green:160,blue:160}));
engine.registerFilter('color_lighten',()=>({red:180,green:180,blue:180}));
engine.registerFilter('image_tag',()=>'<img alt="" width="1200" height="300" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221200%22 height=%22300%22/%3E">');

function menu(handle) {
  const model=menus.find(m=>m.adminHandle===handle);
  assert.ok(model,handle);
  const link=i=>({title:i.label,handle:i.id,url:i.targetPath || '#',links:(i.items||[]).map(link)});
  return {links:model.items.filter(i=>i.status==='verified_current' &&
    (model.id!=='footer'||i.targetPath==='/search')).map(link)};
}
async function sections(path,globals) {
  const spec=json(path);
  let html='';
  for(const id of spec.order){
    const section={...spec.sections[id],id};
    if(section.disabled)continue;
    section.blocks=(section.block_order||[]).map(key=>({...section.blocks[key],id:key}));
    for(const {settings} of [section,...section.blocks]){
      if(settings?.menu)settings.menu=menu(settings.menu);
      if(settings?.image)settings.image={width:1200,aspect_ratio:4};
    }
    const source=read('sections/'+section.type+'.liquid');
    const schema=JSON.parse(source.match(/{% schema %}([\s\S]*?){% endschema %}/)[1]);
    const tag=schema.tag||'div';
    const body=await engine.parseAndRender(tags(source),{}, {globals:{...globals,section}});
    html+='<'+tag+' id="shopify-section-'+id+'" class="shopify-section '+(schema.class||'')+'">'+body+'</'+tag+'>';
  }
  return html;
}
const layout=tags(read('layout/theme.liquid'))
  .replace(/<script type="module">[\s\S]*?<\/script>/,'') // external Standard Events
  .replace("{% sections 'header-group' %}",'{{ header_group }}')
  .replace("{% sections 'footer-group' %}",'{{ footer_group }}');

export async function renderStorefront(path,{host=journey.fixtureHost,handle=path.split('/').pop()}={}){
  const template=path===proposal.retain?'page.contact':proposal.routes.find(r=>r.path===path)?.template;
  assert.ok(template,path);
  const title=journey.routes.find(r=>r.handle===handle)?.title??'Contact';
  const globals={
    shop:{name:'Rhino Lapidary'},settings,template:{name:'page',suffix:template.split('.')[1]},
    page:{handle,title,url:path,content:''},page_title:title,current_page:1,
    request:{host,page_type:'page',path,locale:{iso_code:'en'},origin:'https://'+host},
    routes:{root_url:'/',search_url:'/search',cart_url:'/cart'},cart:{item_count:0,items:[]},
    localization:{available_countries:[],available_languages:[]},
    content_for_header:'<script>window.Shopify={designMode:false}</script>'
  };
  return engine.parseAndRender(layout,{...globals,
    header_group:await sections('sections/header-group.json',globals),
    footer_group:await sections('sections/footer-group.json',globals),
    content_for_layout:await sections('templates/'+template+'.json',globals)
  },{globals});
}
