/* Wspólny most dla generatorów płytowych. Model w AR i pliki DXF powstają z tych samych części. */
(() => {
  const page = document.querySelector("#od") ? "generator" : "meble";
  const label = () => model.selectedOptions[0].textContent.trim();
  const report = text => { document.querySelector("#production-status").textContent = text; };
  let active;
  const requestedModel = new URLSearchParams(location.search).get("model");
  if (requestedModel && [...model.options].some(option => option.value === requestedModel)) {
    model.value = requestedModel;
    model.dispatchEvent(new Event("change"));
  }

  function tableView() {
    const frame = document.querySelector("#od").contentWindow;
    if (!frame.table || frame.cutShapes?.length !== 2) throw new Error("Poczekaj na załadowanie modelu stołu.");
    return frame;
  }

  function controlsForScale() {
    if (model.value === "open") {
      const frame = tableView();
      return [frame.inpRadius, frame.inpHeight, frame.inpThickness, frame.inpSides, frame.inpIntersect];
    }
    return [...document.querySelectorAll("#params input")];
  }

  function scaleDimension(el, i) {
    if (model.value === "open") return i < 2;
    const name = el.getAttribute("aria-label");
    return !name.startsWith("Liczba") && (!name.startsWith("Grubość") || model.value === "frame");
  }

  function getTriangles() {
    const triangles = [];
    if (model.value === "open") {
      const frame = tableView();
      frame.table.updateMatrixWorld(true);
      frame.table.traverse(obj => {
        if (!(obj instanceof frame.THREE.Mesh) || !(obj.geometry instanceof frame.THREE.ExtrudeGeometry)) return;
        const geometry = obj.geometry;
        for (const face of geometry.faces) {
          const points = [face.a, face.b, face.c].map(i => {
            const point = geometry.vertices[i].clone().applyMatrix4(obj.matrixWorld);
            // Oryginalny podgląd unosi blat o 50 mm nad nogami (widok montażowy).
            if (obj.parent === frame.table) point.y -= 50 - frame.thickness;
            return [point.x / 1000, point.y / 1000, point.z / 1000];
          });
          triangles.push(points.flat());
        }
      });
      return {triangles, up:"Y"};
    }
    const tri = (a,b,c) => triangles.push([...a,...b,...c].map(n => n / 1000));
    const quad = (a,b,c,d) => { tri(a,b,c); tri(a,c,d); };
    for (const p of parts) {
      const [u,v] = [p.u,p.v];
      const off = mul([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],p.t);
      const base = p.faces, top = base.map(loop => loop.map(v => plus(v,off)));
      if (base.length === 1) {
        for (let i=1; i<base[0].length-1; i++) {
          tri(base[0][0],base[0][i+1],base[0][i]);
          tri(top[0][0],top[0][i],top[0][i+1]);
        }
      } else if (base.length === 2 && base.every(loop => loop.length === 4)) {
        // Ramka: cztery pasma wokół okna po obu stronach.
        for (let i=0; i<4; i++) {
          const j=(i+1)%4;
          quad(top[0][i],top[0][j],top[1][j],top[1][i]);
          quad(base[0][j],base[0][i],base[1][i],base[1][j]);
        }
      } else { throw new Error("Ten obrys wymaga osobnego opracowania siatki."); }
      base.forEach((loop,k) => loop.forEach((a,i) => {
        const j=(i+1)%loop.length;
        if (k) quad(loop[j],a,top[k][i],top[k][j]);
        else quad(a,loop[j],top[k][j],top[k][i]);
      }));
    }
    return {triangles, up:"Z"};
  }

  function snapshot() {
    return [model.value, ...controlsForScale().map(el => el.value)].join("|");
  }

  document.querySelector("#preview-live").addEventListener("click", () => {
    try {
      const geometry = getTriangles();
      if (!geometry.triangles.length) throw new Error("Brak geometrii do wyświetlenia.");
      const win = window.open("scena-ar.html", "_blank");
      if (!win) throw new Error("Przeglądarka zablokowała nową kartę. Zezwól na jej otwarcie dla generatora.");
      active = {win, model:{...geometry,name:label(),source:page,unit:"m"}, params:controlsForScale().map(el=>Number(el.value)), state:snapshot()};
      report("Otworzono przymiarkę bieżącego wariantu.");
    } catch (error) { report(error.message); }
  });

  function scaleFromPreview(factor) {
    if (!Number.isFinite(factor) || factor <= 0) throw new Error("Nieprawidłowa skala.");
    if (active.state !== snapshot()) throw new Error("Wymiary zostały zmienione w generatorze. Otwórz przymiarkę aktualnego wariantu.");
    const fields = controlsForScale();
    const values = fields.map((el,i) => scaleDimension(el,i) ? Math.round(active.params[i]*factor*1000)/1000 : active.params[i]);
    if (model.value === "nest") {
      const [cell,height,,thickness,count] = active.params;
      values[0] = ((cell*count+(count+1)*thickness)*factor-(count+1)*thickness)/count;
      values[1] = (height+2*thickness)*factor-2*thickness;
    }
    for (const [i,el] of fields.entries()) {
      if (values[i] < Number(el.min) || values[i] > Number(el.max)) throw new Error("Skala wykracza poza zakres wymiarów tego projektu.");
    }
    fields.forEach((el,i) => {
      if (!scaleDimension(el,i)) return;
      if (model.value !== "open") el.step="any";
      el.value=String(values[i]);
      if (el.previousElementSibling?.tagName === "OUTPUT") el.previousElementSibling.textContent = el.value + " mm";
    });
    if (model.value === "open") {
      const frame = tableView();
      frame.drawTable();
      for (const key of ["Radius","Height"]) {
        const output = frame.document.getElementById("out"+key);
        if (output) output.textContent = frame.document.getElementById("inp"+key).value;
      }
    } else { build(); }
    active.state=snapshot();
    report("Zastosowano skalę do wymiarów wariantu. Rysunki CNC uwzględniają te wymiary.");
  }

  window.addEventListener("message", event => {
    const expectedOrigin = location.protocol === "file:" ? "null" : location.origin;
    if (!active || event.source !== active.win || event.origin !== expectedOrigin) return;
    const target = location.protocol === "file:" ? "*" : location.origin;
    if (event.data?.type === "offgritt-ar-ready") active.win.postMessage({type:"offgritt-ar-model",model:active.model},target);
    if (event.data?.type === "offgritt-ar-scale") {
      try { scaleFromPreview(event.data.factor); }
      catch (error) { report(error.message); }
    }
  });

  document.querySelector("#handoff-live").addEventListener("click", async () => {
    try {
      let entries;
      if (model.value === "open") {
        const f = tableView();
        const pieces = f.cutShapes.map((loops,i) => [{name:i?"blat":"noga",loops,t:f.thickness},i?1:f.sides]);
        entries = files(pieces,{model:label(),jednostka:"mm",radius:f.radius,height:f.height,thickness:f.thickness,sides:f.sides,intersect:f.intersect});
        entries["LICENSE-OpenDesk.txt"] = fflate.strToU8(f.document.getElementById("lic").textContent);
        entries["ZRODLO-PROJEKTU.txt"] = fflate.strToU8([
          "Half Sheet Table — projekt Lynton Pepper / Opendesk.",
          "Karta projektu oznacza projekt mebla jako CC0: https://github.com/opendesk/collection/blob/522b7fe9b15c672365c62e5b48f7f4e8996771ff/ranges/zero/half-sheet-table/design.json",
          "Generator R3: https://github.com/opendesk/design-playground/tree/b1e9727cbe5fd3c30d5bee68b56fc8ccff95cde4/opendesk-half-sheet-table",
          "Offgritt: eksport wybranego wariantu do DXF i SVG, krzywe przybliżone odcinkami."
        ].join("\n"));
      } else { entries = files(); }
      await OffgrittCNC.handoff(entries,label(),JSON.parse(fflate.strFromU8(entries["wariant.json"])));
    } catch (error) { report(error.message); }
  });
})();
