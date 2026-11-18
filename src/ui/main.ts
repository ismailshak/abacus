import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { markNative } from "./lib/native.ts";
import { installExternalLinks } from "./lib/external.ts";

markNative();
installExternalLinks();

const target = document.getElementById("app");
if (!target) throw new Error("#app not found");

export default mount(App, { target });
