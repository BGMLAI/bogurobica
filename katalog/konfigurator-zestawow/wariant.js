(() => {
  const el = id => document.getElementById(id);
  const catalog = globalThis.ProjektyCNC;
  globalThis.DaneCNC = Object.create(null);
  const loads = new Map();
  const current = () => catalog.find(item => item.key === el("project").value);
  for (const project of catalog) el("project").add(new Option(project.label + " · " + project.name,project.key));
  const requested = new URLSearchParams(location.search).get("model");
  if (catalog.some(item => item.key === requested)) el("project").value=requested;

  function showDrawings() {
    const list = current().variants[el("variant").value];
    el("drawings").replaceChildren(...list.map(path => {
      const item = document.createElement("li"); item.textContent = path.split("/").pop(); return item;
    }));
    el("status").textContent="";
  }
  function selectProject() {
    const project=current();
    el("name").textContent=project.name; el("job").value=project.name;
    el("image").src="../gospodarstwo/"+project.image; el("image").alt=project.label+" · "+project.name;
    el("original").href="../gospodarstwo/"+project.package; el("source").href=project.source;
    el("credit").textContent=project.author+" · CC "+project.license.toUpperCase()+" 4.0";
    el("variant").replaceChildren(...Object.keys(project.variants).map(name => new Option(name,name)));
    showDrawings();
  }
  function loadBundle(key) {
    if (!loads.has(key)) loads.set(key,new Promise((resolve,reject) => {
      const script=document.createElement("script"); script.src=key+".js";
      script.onload=resolve; script.onerror=()=>{loads.delete(key);script.remove();reject(new Error("Brak pliku danych wybranego projektu."));};
      document.head.append(script);
    }));
    return loads.get(key);
  }
  el("project").onchange=selectProject; el("variant").onchange=showDrawings; selectProject();
  document.querySelector("form").onsubmit=async event => {
    event.preventDefault();
    const project=current(), variant=el("variant").value, title=el("job").value.trim(), count=Number(el("quantity").value);
    if (!title || !Number.isInteger(count) || count<1 || count>999) {el("status").textContent="Podaj nazwę i liczbę zestawów od 1 do 999.";return;}
    const wanted=new Set(project.variants[variant]);
    try {
      await loadBundle(project.key);
      const bytes=Uint8Array.from(atob(globalThis.DaneCNC[project.key]),c=>c.charCodeAt(0));
      const selected=fflate.unzipSync(bytes,{filter:entry=>wanted.has(entry.name)||/\.(md|txt)$/i.test(entry.name)});
      if (![...wanted].every(path=>Object.hasOwn(selected,path))) throw new Error("Niekompletny wariant rysunków.");
      await OffgrittCNC.handoff(selected,title,{projekt:project.name,wersja_git:project.sha,autor:project.author,
        licencja:"CC "+project.license.toUpperCase()+" 4.0",zrodlo:project.source,liczba_zestawow:count,wariant:variant,skala_oryginalu:1});
    } catch (error) { el("status").textContent=error.message; }
  };
})();
