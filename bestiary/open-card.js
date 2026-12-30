// Opens one card from the address, for example /bestiary/#nesting-cuckoo.
// Crookbook links to the cards this way.
(() => {
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let tries = 0;
  const open = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id || document.getElementById(id)) return;
    const pre = "Inspect full dossier for ";
    const b = [...document.querySelectorAll(`button[aria-label^="${pre}"]`)].find(x => slug(x.getAttribute("aria-label").slice(pre.length)) === id);
    if (b) { b.scrollIntoView({ block: "center" }); b.click(); }
    else if (tries++ < 40) setTimeout(open, 150);
  };
  addEventListener("hashchange", () => { tries = 0; open(); });
  open();
})();
