const moduleId = "sarc-slots";
const sizes = {tiny:"Diminuto · Pocket", small:"Pequeño · ½ slot", normal:"Normal · 1 slot"};

Hooks.on("renderApplicationV2", (app, root) => {
  if (game.system.id !== "nimble" || !(app instanceof foundry.applications.sheets.ItemSheetV2)) return;
  const item = app.document;
  if (item.type !== "object" || !game.user.isGM) return;
  const header = root.querySelector(".window-content");
  if (!header) return;
  header.querySelector(".sarc-size")?.remove();
  const select = document.createElement("select");
  select.className = "sarc-size";
  select.title = "Tamaño en el inventario";
  select.setAttribute("aria-label", select.title);
  select.style.cssText = "position:relative;z-index:100;pointer-events:auto;cursor:pointer;margin:4px 12px;align-self:start;width:154px;max-width:46%;height:24px;font-size:12px;background:#242128;color:white;flex:none";
  for (const [key, label] of Object.entries(sizes)) select.add(new Option(label, key));
  const saved = item.getFlag(moduleId, "size");
  select.value = Object.hasOwn(sizes, saved) ? saved : "normal";
  select.disabled = !app.isEditable || !!item.compendium?.locked;
  for (const event of ["pointerdown","mousedown","dblclick","click"]) {
    select.addEventListener(event, e => e.stopPropagation());
  }
  select.addEventListener("change", async e => {
    e.stopPropagation();
    select.disabled = true;
    try {
      await item.setFlag(moduleId, "size", select.value);
    } catch (error) {
      select.value = saved ?? "normal";
      ui.notifications.error("No se pudo guardar el tamaño.");
      console.error(error);
    } finally {
      select.disabled = false;
    }
  });
  header.prepend(select);
});




// Extend only the module UI
const watchers=new WeakMap();
const defaults = {h:2,w:4,b:6,bonus:true};
function needsBothHands(item,str){
  const props=item.system.properties;
  if(!Array.from(props?.selected??[]).includes("twoHanded"))return false;
  const req=props.strengthRequirement;
  return !(req?.overridesTwoHanded===true && Number.isFinite(req.value) && str>=req.value);
}
function board(actor) {
  const cfg={...defaults,...actor.getFlag(moduleId,"capacity")};
  const str=Number(actor.system.abilities?.strength?.mod??0);
  const data=actor.getFlag(moduleId,"layout")??{};
  const cells=new Map(), units=new Map(), positions=new Map();
  const pockets=new Set(data.pockets??[]);
  for(const zone of ["h","w","b"]){
    for(let n=0;n<cfg[zone]+(zone==="b"&&cfg.bonus?3:0);n++){
      const key=zone+n;
      const req=n-cfg.b+3;
      cells.set(key,{key,zone,ids:[],pocket:zone==="b"&&pockets.has(key),lock:zone==="b"&&req>=3&&str<req?req:0});
    }
  }
  for(const item of actor.items){
    if(item.type!=="object") continue;
    const size=item.getFlag(moduleId,"size")??"normal";
    const two=needsBothHands(item,str);
    const count=Math.max(0,Math.floor(item.system.quantity??1));
    for(let i=0;i<count;i++) units.set(item.id+"-"+i,{item,size,two});
  }
  function place(id,key){
    const u=units.get(id), cell=cells.get(key);
    if(!cell||cell.lock||!u||positions.has(id)) return false;
    const targets=[cell];
    if(cell.zone==="h"){
      if(cell.ids.length) return false;
      if(u.two){
        const extra=[...cells.values()].find(c=>c!==cell&&c.zone==="h"&&!c.ids.length);
        if(!extra)return false;
        targets.push(extra);
      }
    }else if(cell.pocket){
      if(u.size!=="tiny"||cell.ids.length>=4)return false;
    }else if(u.size==="tiny"||cell.ids.length>=2||cell.ids.length&&(u.size!=="small"||units.get(cell.ids[0]).size!=="small"))return false;
    targets.forEach(c=>c.ids.push(id));
    positions.set(id,key);
    return true;
  }
  function remove(id){
    positions.delete(id);
    for(const c of cells.values())c.ids=c.ids.filter(x=>x!==id);
  }
  for(const [id,key] of data.entries??[])place(id,key);
  function move(id,key,other){
    if(!units.has(id)||positions.get(id)===key||cells.get(key)?.ids.includes(id))return false;
    const old=positions.get(id);
    remove(id);
    if(!key||place(id,key))return true;
    if(!other||!cells.get(key)?.ids.includes(other)||!old)return false;
    remove(other);
    return place(id,key)&&place(other,old);
  }
  return {cfg,str,cells,units,positions,pockets,move,serialize:()=>({entries:[...positions],pockets:[...pockets]})};
}
function turn(actor){
  const combat=game.combat;
  if(!combat?.started)return null;
  const unit=combat.turns.find(t=>t.actor?.uuid===actor.uuid);
  if(!unit)return null;
  const stamp=[combat.id,combat.round,combat.turn,combat.combatant?.id].join("/");
  return {unit,stamp,paid:actor.getFlag(moduleId,"swap")===stamp};
}
const busy=new Set();
async function commit(actor,layout,charge){
  const t=charge&&turn(actor);
  const patch={"flags.sarc-slots.layout":layout};
  if(t&&charge!=="throw")patch["flags.sarc-slots.swap"]=t.stamp;
  if(!t||(!t.paid&&charge!=="throw"))return actor.update(patch);
  const path="system.actions.base.current";
  const ap=t.unit.system.actions?.base?.current;
  if(!Number.isFinite(ap)||ap<1)throw Error("Falta 1 AP.");
  if(!t.unit.canUserModify(game.user,"update"))throw Error("El GM debe realizar este movimiento.");
  await t.unit.update({[path]:ap-1});
  try{await actor.update(patch)}
  catch(e){
    if(t.unit.system.actions.base.current===ap-1)await t.unit.update({[path]:ap});
    throw e;
  }
}

const panels=new Map();
async function discardUnit(actor,b,id){
  const item=b.units.get(id)?.item;
  if(!item||!actor.isOwner||actor.items.get(item.id)!==item)throw Error("Objeto no disponible.");
  if(item.system.container?.enabled||actor.items.some(i=>i.system?.containerId===item.id))
    throw Error("Gestiona los contenedores desde My Inventory.");
  const qty=Number(item.system.quantity??1);
  if(!Number.isSafeInteger(qty)||qty<1)throw Error("Cantidad no válida.");
  const revision=item._stats?.modifiedTime;
  const esc=foundry.utils.escapeHTML;
  const confirmed=await foundry.applications.api.DialogV2.confirm({
    window:{title:"Descartar objeto"},rejectClose:false,
    content:"<p>¿Eliminar <strong>1 × "+esc(item.name)+"</strong> del inventario de "+esc(actor.name)+"?</p><p>Quedarán "+(qty-1)+" unidades. Esta acción es permanente.</p>",
    yes:{label:"Eliminar 1",icon:"fa-solid fa-trash"},no:{label:"Cancelar",default:true}
  });
  if(confirmed!==true)return;
  if(!actor.isOwner||actor.items.get(item.id)!==item||item._stats?.modifiedTime!==revision||
     Number(item.system.quantity??1)!==qty||JSON.stringify(board(actor).serialize())!==JSON.stringify(b.serialize()))
    throw Error("El inventario cambió. Vuelve a elegir el objeto.");
  const layout=b.serialize(),last=item.id+"-"+(qty-1);
  layout.entries=layout.entries.filter(([key])=>key!==id).map(([key,pos])=>[key===last?id:key,pos]);
  if(qty>1){
    await item.update({"system.quantity":qty-1});
    if(item.system.quantity!==qty-1)throw Error("No se pudo reducir la cantidad.");
  }else{
    await actor.deleteEmbeddedDocuments("Item",[item.id]);
    if(actor.items.has(item.id))throw Error("No se pudo eliminar el objeto.");
  }
  await actor.setFlag(moduleId,"layout",layout);
}
function drawSlots(panel,actor){
  panels.set(panel,actor);
  panel.replaceChildren();
  const b=board(actor), t=turn(actor);
  let selected;
  function el(parent,tag,text="",style=""){
    const e=document.createElement(tag);
    e.textContent=text;e.style.cssText=style;
    if(tag==="button")e.type="button";
    parent.append(e);return e;
  }
  const flex="display:flex;align-items:center;gap:5px;";
  const grid="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;";
  const heading="font-weight:bold;letter-spacing:1px;color:var(--nimble-ui-ink);margin:7px 0 3px;";
  const bar=el(panel,"div","",flex+"justify-content:space-between;flex-wrap:wrap");
  const hint=el(bar,"small",t?(t.paid?"Siguiente cambio · 1 AP":"Cambio gratuito"):"Arrastra o selecciona un objeto y pulsa un espacio");
  const warn=m=>ui.notifications.warn(m);
  async function act(fn){
    if(!actor.isOwner)return warn("Sin permiso para modificar el inventario.");
    if(busy.has(actor.uuid))return;
    busy.add(actor.uuid);
    try{await fn(board(actor))}
    catch(e){warn(e.message);console.error(e)}
    finally{busy.delete(actor.uuid);if(panel.isConnected)drawSlots(panel,actor)}
  }
  function button(p,label,fn){
    const e=el(p,"button",label,"width:auto;min-height:24px;height:auto;padding:3px 8px;font-size:12px");
    e.onclick=ev=>{ev.stopPropagation();fn(ev)};
    return e;
  }
  if(actor.isOwner)button(bar,"Pasar",()=>{
    if(!selected)return warn("Selecciona primero un objeto y marca al aliado como objetivo.");
    act(fresh=>give(actor,fresh,selected));
  });
  if(game.user.isGM){
    const details=el(bar,"details");
    el(details,"summary","⚙ Capacidad","cursor:pointer");
    const controls={};
    for(const [k,name] of Object.entries({h:"Held",w:"Worn",b:"Backpack",bonus:"Bonus STR"})){
      const l=el(details,"label",name,flex+"justify-content:space-between");
      const input=controls[k]=el(l,"input","","width:58px");
      if(k==="bonus"){input.type="checkbox";input.checked=b.cfg[k]}
      else{input.type="number";input.min=0;input.max=100;input.value=b.cfg[k]}
    }
    button(details,"Aplicar",()=>act(async()=>{
      const cfg={bonus:controls.bonus.checked};
      for(const k of ["h","w","b"]){
        const n=controls[k].valueAsNumber;
        if(!Number.isInteger(n)||n<0||n>100)throw Error("Usa valores enteros de 0 a 100.");
        cfg[k]=n;
      }
      await actor.setFlag(moduleId,"capacity",cfg);
    }));
  }
  function send(id,key,other){
    if(key==="discard")return act(fresh=>discardUnit(actor,fresh,id));
    act(async fresh=>{
      if(!key&&turn(actor))throw Error("En combate mueve directamente al destino.");
      if(!fresh.move(id,key,other))throw Error("No cabe ahí. Comprueba el tamaño, las manos libres y la Fuerza.");
      await commit(actor,fresh.serialize(),true);
    });
  }
  function target(box,key){
    box.dataset.sarcTarget=key??"";
    box.onclick=()=>{if(selected)send(selected,key)};
    box.ondragover=e=>{e.preventDefault();e.stopPropagation();box.style.outline="1px solid #e4bb87"};
    box.ondragleave=()=>box.style.outline="";
    box.ondrop=e=>{
      e.preventDefault();e.stopPropagation();box.style.outline="";
      const id=e.dataTransfer.getData("application/x-sarc");
      if(!b.units.has(id))return warn("Usa objetos del inventario de este personaje.");
      send(id,key,e.target.closest("[data-unit]")?.dataset.unit);
    };
  }
  function card(p,id,list=false){
    const {item,size,two}=b.units.get(id);
    const e=el(p,"button","",flex+"flex:1;min-width:0;width:100%;padding:4px;height:auto;min-height:30px;white-space:normal;line-height:1.1;font-size:12px");
    e.dataset.unit=id;e.title=item.name+" · "+sizes[size]+" · Clic derecho para editar";
    const img=el(e,"img","","width:22px;height:22px;object-fit:cover;flex:none");
    img.src=item.img;img.draggable=false;
    el(e,"span",item.name+(two?" · 2M":""),"overflow-wrap:anywhere;min-width:0");
    if(list)el(e,"small",sizes[size],"margin-left:auto;white-space:nowrap");
    e.draggable=false;
    let drag=null,suppress=false;
    function clear(){
      if(drag?.over)drag.over.style.outline="";
      drag?.ghost?.remove();
      drag=null;
    }
    e.onpointerdown=ev=>{
      if(ev.button!==0||!actor.isOwner)return;
      suppress=false;
      drag={x:ev.clientX,y:ev.clientY};
      e.setPointerCapture(ev.pointerId);
      ev.stopPropagation();
    };
    e.onpointermove=ev=>{
      if(!drag)return;
      if(!drag.ghost){
        if(Math.hypot(ev.clientX-drag.x,ev.clientY-drag.y)<5)return;
        drag.ghost=el(panel.ownerDocument.body,"div",item.name,"position:fixed;pointer-events:none;z-index:1000000;background:#25232b;color:#ffe7c2;padding:5px 10px;border:1px solid #bd9968;border-radius:5px");
      }
      drag.ghost.style.left=(ev.clientX+12)+"px";
      drag.ghost.style.top=(ev.clientY+12)+"px";
      if(drag.over)drag.over.style.outline="";
      const over=panel.ownerDocument.elementFromPoint(ev.clientX,ev.clientY)?.closest("[data-sarc-target]");
      drag.over=over&&panel.contains(over)?over:null;
      if(drag.over)drag.over.style.outline="1px solid #e4bb87";
    };
    e.onpointerup=ev=>{
      if(!drag)return;
      const hit=panel.ownerDocument.elementFromPoint(ev.clientX,ev.clientY);
      const dest=hit?.closest("[data-sarc-target]");
      suppress=!!drag.ghost||Math.hypot(ev.clientX-drag.x,ev.clientY-drag.y)>5;
      clear();
      if(suppress&&dest&&panel.contains(dest))send(id,dest.dataset.sarcTarget||null,hit.closest("[data-unit]")?.dataset.unit);
    };
    e.onpointercancel=e.onlostpointercapture=clear;
    e.oncontextmenu=ev=>{ev.preventDefault();ev.stopPropagation();item.sheet.render(true)};
    e.onclick=ev=>{
      ev.stopPropagation();
      if(suppress){suppress=false;return}
      if(selected&&selected!==id&&b.positions.has(id))return send(selected,b.positions.get(id),id);
      selected=selected===id?null:id;
      for(const node of panel.querySelectorAll("[data-unit]"))node.style.outline=node.dataset.unit===selected?"2px solid #f2bb7c":"";
      hint.textContent=selected?"Seleccionado · "+b.units.get(selected).item.name:"Selecciona un objeto";
    };
  }
  function cell(parent,c){
    const box=el(parent,"div","",flex+"position:relative;min-width:0;min-height:62px;justify-content:center;border-radius:6px;background:#8881;border:1px "+(c.zone==="h"?"solid":"dashed")+" var(--nimble-ui-line)");
    if(c.lock){el(box,"span","🔒 STR +"+c.lock,"opacity:.65");return}
    target(box,c.key);
    if(c.zone==="b"){
      box.title="Clic derecho para convertir en Pocket o deshacerlo";
      box.oncontextmenu=e=>{
        e.preventDefault();e.stopPropagation();
        act(async fresh=>{
          const current=fresh.cells.get(c.key);
          if(!current||current.lock||current.ids.length)throw Error("Vacía el espacio primero.");
          if(current.pocket)fresh.pockets.delete(c.key);else fresh.pockets.add(c.key);
          await commit(actor,fresh.serialize(),false);
        });
      };
    }
    if(c.pocket){
      box.style.display="grid";box.style.gridTemplateColumns="repeat(2,minmax(0,1fr))";
      el(box,"small","POCKET · "+c.ids.length+"/4","grid-column:span 2;text-align:center;color:#e6c59a");
      c.ids.forEach(id=>card(box,id));
      for(let i=c.ids.length;i<4;i++)el(box,"span","+","text-align:center;opacity:.45");
    }else if(c.ids.length){
      c.ids.forEach(id=>card(box,id));
      if(c.zone!=="h"&&c.ids.length===1&&b.units.get(c.ids[0]).size==="small")el(box,"span","½ libre","flex:1;text-align:center;opacity:.55");
    }else el(box,"i","","opacity:.45;font-size:18px").className="fa-solid fa-"+({w:"shirt",h:"hand",b:"bag-shopping"})[c.zone];
  }
  const row=el(panel,"div","",grid);
  const zone=k=>[...b.cells.values()].filter(c=>c.zone===k);
  const worn=zone("w"),hands=zone("h");
  if(worn.length&&hands.length===2){
    el(row,"span","WORN",heading);el(row,"span","HELD",heading+"grid-column:span 2;text-align:center");
    [worn.shift(),...hands,...worn].forEach(c=>cell(row,c));
  }else for(const [name,group] of [["HELD",hands],["WORN",worn]]){
    el(row,"span",name,heading+"grid-column:1/-1");group.forEach(c=>cell(row,c));
  }
  el(panel,"div","BACKPACK · STR "+(b.str>=0?"+":"")+b.str,heading);
  const bag=el(panel,"div","",grid);
  zone("b").forEach(c=>cell(bag,c));
  el(panel,"small","Clic derecho en un espacio vacío de la mochila para alternar Pocket.","opacity:.8");
  const unplaced=[...b.units.keys()].filter(id=>!b.positions.has(id));
  const pool=el(panel,"div","","min-height:52px;border:1px dashed var(--nimble-ui-line);margin-top:8px;padding:4px");
  target(pool,null);
  el(pool,"div","SIN ASIGNAR · "+unplaced.length,heading);
  unplaced.forEach(id=>card(pool,id,true));
  if(actor.isOwner){
    const bin=el(panel,"button","",flex+"width:100%;height:auto;min-height:48px;margin:8px 0;justify-content:center;border:1px dashed #dc8277;border-radius:6px;color:#ffc0b7;background:#8e38252b");
    el(bin,"i").className="fa-solid fa-trash";
    el(bin,"strong","Descartar");
    el(bin,"small","· Eliminar una unidad");
    target(bin,"discard");
    bin.onclick=()=>selected?send(selected,"discard"):warn("Arrastra o selecciona un objeto para descartarlo.");
    bin.ondrop=e=>{e.preventDefault();e.stopPropagation();bin.style.outline=""};
  }

}
function refresh(actor){
  for(const [panel,a] of panels){
    if(!panel.isConnected)panels.delete(panel);
    else if(!actor||a.uuid===actor.uuid)drawSlots(panel,a);
  }
}
for(const hook of ["updateItem","createItem","deleteItem"]) Hooks.on(hook,item=>{if(item.parent)refresh(item.parent)});
Hooks.on("updateActor",actor=>refresh(actor));
Hooks.on("updateCombat",()=>refresh());
Hooks.on("deleteCombat",()=>refresh());

Hooks.on("getHeaderControlsApplicationV2",(app,controls)=>{
  const actor=app.document;
  if(game.system.id!=="nimble"||actor?.documentName!=="Actor"||!["npc","minion","soloMonster"].includes(actor.type)||!actor.isOwner)return;
  controls.push({icon:"fa-solid fa-bag-shopping",label:"Slots",action:"sarcInventory",onClick:()=>{
    const dialog=new foundry.applications.api.DialogV2({
      window:{title:actor.name+" · Slots"},position:{width:520},
      content:'<div class="sarc-npc" style="max-height:65vh;overflow:auto;--nimble-ui-line:#8888"></div>',
      buttons:[{action:"done",label:"Cerrar"}]
    });
    dialog.addEventListener("render",()=>drawSlots(dialog.element.querySelector(".sarc-npc"),actor));
    dialog.render(true);
  }});
});

// Transfers use ordinary document permissions. No privileged socket handlers.
async function give(actor,source,id){
  const targets=[...game.user.targets];
  const token=targets[0], dest=token?.actor;
  const candidates=actor.getActiveTokens().filter(t=>t.actor?.uuid===actor.uuid);
  const from=candidates.length===1?candidates[0]:candidates.find(t=>t.controlled);
  if(!from||targets.length!==1||!dest||actor.uuid===dest.uuid)throw Error("Selecciona tu token y marca un único aliado como objetivo.");
  if(!dest.isOwner)throw Error("El GM debe hacer el pase si no controlas ambas fichas.");
  if(from.document.disposition!==token.document.disposition)throw Error("El objetivo debe ser aliado.");
  if(!canvas.grid.type)throw Error("El pase requiere una escena con cuadrícula.");
  const adjacent=()=>canvas.grid.measurePath([from.center,token.center]).distance<=canvas.scene.grid.distance;
  const toss=!adjacent();
  const unit=source.units.get(id);
  if(!unit)throw Error("Objeto no disponible.");
  const item=unit.item;
  if(item.system.containerId||actor.items.some(i=>i.system?.containerId===item.id)||item.system.container?.id)
    throw Error("Usa el inventario de Nimble para mover contenedores o su contenido.");
  const before=item.toObject(), qty=Number(before.system.quantity??1);
  const copy=item.toObject();
  delete copy._id;delete copy._stats;delete copy.folder;
  copy.system.quantity=1;
  if("equipped" in copy.system)copy.system.equipped=false;
  const reserve=()=>{
    const b=board(dest);
    const two=needsBothHands(item,b.str); b.units.set("incoming",{...unit,two});
    const cell=[...b.cells.values()].find(c=>c.zone==="h"&&b.move("incoming",c.key));
    if(!cell)throw Error(two?"El receptor necesita dos manos libres.":"El receptor necesita una mano libre.");
    return cell.key;
  };
  reserve();
  const stamp=turn(actor)?.stamp;
  const cost=toss?"Lanzar · 1 AP":turn(actor)?.paid?"Pasar · 1 AP":"Pasar · gratis";
  if(toss&&!turn(actor))throw Error("Para lanzar con coste de AP se necesita combate activo.");
  const escape=foundry.utils.escapeHTML;
  if(!await foundry.applications.api.DialogV2.confirm({window:{title:cost},content:"<p>"+escape(item.name)+" → "+escape(dest.name)+"</p>"}))return;
  if(stamp!==turn(actor)?.stamp||JSON.stringify(board(actor).serialize())!==JSON.stringify(source.serialize())||!game.user.targets.has(token)||toss===adjacent()||actor.items.get(item.id)!==item||item._stats.modifiedTime!==before._stats.modifiedTime||busy.has(dest.uuid))throw Error("La situación cambió. Inténtalo de nuevo.");
  const key=reserve();
  const t=turn(actor);
  if((toss||t?.paid)&&!(t?.unit.system.actions?.base?.current>0))throw Error("Falta 1 AP.");
  busy.add(dest.uuid);
  let received,removed=false;
  try{
    [received]=await dest.createEmbeddedDocuments("Item",[copy]);
    if(!received)throw Error("El receptor rechazó el objeto.");
    const target=board(dest);
    if(!target.move(received.id+"-0",key))throw Error("El destino se ocupó.");
    await dest.setFlag(moduleId,"layout",target.serialize());
    const entries=source.serialize();
    entries.entries=entries.entries.filter(([k])=>k!==id).map(([k,v])=>[k===item.id+"-"+(qty-1)?id:k,v]);
    if(qty>1){
      await item.update({"system.quantity":qty-1});
      removed=item.system.quantity===qty-1;
    }else{
      await actor.deleteEmbeddedDocuments("Item",[item.id]);
      removed=!actor.items.has(item.id);
    }
    if(!removed)throw Error("No se pudo retirar el objeto.");
    await commit(actor,entries,toss?"throw":true);
  }catch(e){
    if(received&&!removed&&actor.items.has(item.id)&&Number(item.system.quantity??1)===qty)
      await dest.deleteEmbeddedDocuments("Item",[received.id]);
    if(removed)throw Error("Objeto transferido. Revisa los AP y la distribución antes de continuar.");
    throw e;
  }finally{busy.delete(dest.uuid)}
}

function mountInventory(root,actor){
  for(const p of root.querySelectorAll(".sarc-panel"))if(!p.previousElementSibling?.previousElementSibling?.querySelector(".sarc-tab")){panels.delete(p);p.remove()}
  const tabs=root.querySelector('.body > .tabs[role="tablist"]:has(+ .bar)');
  if(!tabs || tabs.querySelector(".sarc-tab")) return;
  const native=[...tabs.querySelectorAll(':scope > button[role="tab"]')];
  if(native.length!==2) return;
  const tab=document.createElement("button");
  tab.className=native[1].className+" sarc-tab";
  tab.type="button";
  tab.role="tab";
  tab.textContent="Slots";
  tab.ariaSelected="false";
  const panel=document.createElement("section");
  panel.className="sarc-panel";
  panel.role="tabpanel";
  panel.setAttribute("aria-label","Slots");
  const style=document.createElement("style");
  style.textContent='.tabs:has(>.sarc-tab[aria-selected=true]) ~ :not(.sarc-panel),.tabs:has(>.sarc-tab[aria-selected=false]) ~ .sarc-panel{display:none!important}';
  let previous;
  tab.onclick=()=>{
    if(tab.ariaSelected==="true") return;
    drawSlots(panel,actor);
    previous=native.find(b=>b.ariaSelected==="true");
    if(previous) previous.ariaSelected="false";
    tab.ariaSelected="true";
  };
  tabs.addEventListener("click",e=>{
    if(tab.ariaSelected==="true" && native.some(b=>b.contains(e.target))){
      tab.ariaSelected="false";
      if(previous) previous.ariaSelected="true";
    }
  },true);
  tabs.append(tab);
  tabs.after(style,panel);
}
Hooks.on("renderApplicationV2",(app,root)=>{
  if(game.system.id!=="nimble" || app.document?.documentName!=="Actor") return;
  watchers.get(app)?.disconnect();
  const update=()=>mountInventory(root,app.document);
  const observer=new MutationObserver(update);
  watchers.set(app,observer);
  observer.observe(root,{childList:true,subtree:true});
  update();
});
Hooks.on("closeApplicationV2",app=>{watchers.get(app)?.disconnect();for(const p of panels.keys())if(!p.isConnected||app.element?.contains(p))panels.delete(p)});



