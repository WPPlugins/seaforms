/**
 * The Seaforms admin page: the builder for every form on the site. A form saved here is stored once,
 * and every page with its block or shortcode shows it.
 */
import { openBuilder, placedFrom, siteLook, storedForms, storeForm } from "./site.ts";

const root = document.getElementById("seaforms-admin");
if (root) {
  void openBuilder(root, {
    mode: "admin",
    placed: async () => placedFrom(await storedForms(), () => false),
    look: siteLook,
    async place(sent) {
      const { def, created } = await storeForm(sent);
      return created
        ? `Saved to your site. Put it on a page with the Seaforms block, or paste [seaforms id="${def.id}"].`
        : "Updated on your site. Every page with this form shows the change now.";
    },
    notify: () => {},
  });
}
