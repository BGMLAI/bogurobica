/* Lokalne przekazanie tej wersji projektu do wybranego przez użytkownika warsztatu. */
window.OffgrittCNC = (() => {
  let dialog, file, message, description;

  function makeButton(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", async () => {
      try { await action(); }
      catch (error) {
        message.textContent = error.name === "AbortError" ? "Anulowano." : "Przekazanie nie powiodło się. " + error.message;
      }
    });
    return button;
  }

  function createDialog() {
    dialog = document.createElement("dialog");
    dialog.setAttribute("aria-labelledby", "offgritt-job-title");
    dialog.style.cssText = "max-width:min(31rem,92vw);border:1px solid #8eaa9b;border-radius:12px;padding:1.4rem;color:#18392e;background:#fffefa";
    const title = document.createElement("h2");
    title.id = "offgritt-job-title";
    title.textContent = "Przekaż do pracowni CNC";
    description = document.createElement("p");
    message = document.createElement("p");
    message.setAttribute("role", "status");
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:grid;gap:.6rem";
    const save = makeButton("Zapisz w folderze pracowni…", async () => {
      const target = await window.showSaveFilePicker({suggestedName:file.name, types:[{description:"Paczka CNC", accept:{"application/zip":[".zip"]}}]});
      const stream = await target.createWritable();
      try { await stream.write(file); await stream.close(); }
      catch (error) { await stream.abort().catch(() => {}); throw error; }
      message.textContent = "Zapisano zlecenie w wybranym pliku.";
    });
    save.dataset.mode = "save";
    const share = makeButton("Wybierz odbiorcę i udostępnij…", async () => {
      await navigator.share({files:[file]});
      message.textContent = "Przekazano paczkę do wybranej aplikacji.";
    });
    share.dataset.mode = "share";
    const download = makeButton("Pobierz paczkę dla warsztatu", () => {
      const link = document.createElement("a"), url = URL.createObjectURL(file);
      link.href = url; link.download = file.name; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      message.textContent = "Uruchomiono pobieranie. Pobrany ZIP można przekazać operatorowi CNC.";
    });
    buttons.append(save, share, download, makeButton("Zamknij", () => dialog.close()));
    dialog.append(title, description, buttons, message);
    document.body.append(dialog);
  }

  async function handoff(entries, name, variant = {}) {
    const title = String(name || "Projekt CNC");
    const stem = title.normalize("NFKD").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0,70) || "projekt";
    if (entries instanceof Blob) entries = fflate.unzipSync(new Uint8Array(await entries.arrayBuffer()));
    const drawings = Object.keys(entries).filter(path => /\.(dxf|dwg)$/i.test(path));
    if (!drawings.length) throw new Error("Ten wariant nie ma jeszcze rysunku DXF lub DWG.");
    const id = crypto.randomUUID?.() || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const job = {id, projekt:title, utworzono:new Date().toISOString(), wariant:variant,
      pliki_dxf:drawings.filter(path => /\.dxf$/i.test(path)),
      pliki_dwg:drawings.filter(path => /\.dwg$/i.test(path)),
      etap:"Geometria do przygotowania ścieżek CAM w pracowni."};
    const packed = {...entries, "zlecenie-cnc.json":fflate.strToU8(JSON.stringify(job, null, 2))};
    for (const key of Object.keys(packed)) if (typeof packed[key] === "string") packed[key] = fflate.strToU8(packed[key]);
    file = new File([fflate.zipSync(packed)], stem + "-" + id.slice(0,8) + "-CNC.zip", {type:"application/zip"});
    if (!dialog) createDialog();
    description.textContent = title + " · liczba rysunków CAD: " + drawings.length + ". Paczka zawiera rysunki i zapis wybranego wariantu do przygotowania obróbki.";
    dialog.querySelector('[data-mode="save"]').hidden = typeof window.showSaveFilePicker !== "function";
    dialog.querySelector('[data-mode="share"]').hidden = !(navigator.share && navigator.canShare?.({files:[file]}));
    message.textContent = "";
    if (!dialog.open) dialog.showModal();
  }
  return {handoff};
})();
