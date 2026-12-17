import { useState } from "react";
import { TextField } from "../forms.tsx";
import { CopyPrompt } from "./copy-prompt.tsx";
import { buildPrompt, type PromptOptions } from "./prompt.ts";

const MAX_OPTION_LENGTH = 80;
const START: PromptOptions = {
  theme: "",
  colourA: "#0b6246",
  colourB: "#b45309",
  title: "",
  course: "",
};

// A short form that becomes a prompt for an AI tool the editor chooses. The app
// asks no AI service anything.
export function PromptBuilder() {
  const [options, setOptions] = useState(START);
  const set =
    (key: keyof PromptOptions) => (event: { target: { value: string } }) =>
      setOptions((now) => ({ ...now, [key]: event.target.value }));

  return (
    <section aria-labelledby="prompt-heading">
      <h2 id="prompt-heading">Ask an AI tool for a template</h2>
      <p>
        Fill in the look you want, copy the prompt, and paste it into any AI
        tool. This app does not send anything to an AI service.
      </p>
      <TextField
        label="Theme"
        hint="For example: space explorers."
        maxLength={MAX_OPTION_LENGTH}
        value={options.theme}
        onChange={set("theme")}
      />
      <TextField
        label="Main colour"
        type="color"
        value={options.colourA}
        onChange={set("colourA")}
      />
      <TextField
        label="Second colour"
        type="color"
        value={options.colourB}
        onChange={set("colourB")}
      />
      <TextField
        label="Title on the certificate"
        maxLength={MAX_OPTION_LENGTH}
        value={options.title}
        onChange={set("title")}
      />
      <TextField
        label="Course"
        maxLength={MAX_OPTION_LENGTH}
        value={options.course}
        onChange={set("course")}
      />
      <CopyPrompt label="Prompt for your AI tool" text={buildPrompt(options)} />
    </section>
  );
}
