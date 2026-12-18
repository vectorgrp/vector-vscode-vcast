# Reqs2x CLI Reference

## Overview

Reqs2x is a suite of command-line tools that leverage Large Language Models (LLMs) to automate requirements engineering and test generation workflows. The tools include:

* `llm2check` - Validate LLM configuration
* `code2reqs` - Generate requirements from source code
* `panreq` - Convert requirements formats and infer traceability
* `reqs2tests` - Generate VectorCAST test cases from requirements
* `reqs2check` - Check existing requirements against the code that implements them
* `tests2check` - Check that existing tests check the requirements they are linked to

All tools require a configured LLM provider. See [LLM Configuration](#llm-configuration) for setup instructions.

## LLM Configuration

Before using any Reqs2x tool, you must configure access to an LLM provider via environment variables.

### Supported Providers

The following LLM providers are supported:

| Provider | Description |
|----------|-------------|
| `azure_openai` | Azure OpenAI Service |
| `openai` | OpenAI API (can be used with any OpenAI-compatible APIs, e.g., Ollama, vLLM, ...) |
| `anthropic` | Anthropic Claude API |
| `litellm` | LiteLLM (can be used to flexibly incorporate backends not covered by the three above) |
| `nele` | nele.ai gateway (synchronous chat-completion endpoint only) |

### Environment Variables

All environment variables use the prefix `VCAST_REQS2X_`. The required variables depend on your chosen provider.

**Azure OpenAI:**

```bash
VCAST_REQS2X_AZURE_OPENAI_API_KEY=<your-api-key>
VCAST_REQS2X_AZURE_OPENAI_API_VERSION=<api-version> # e.g., 2024-12-01-preview
VCAST_REQS2X_AZURE_OPENAI_BASE_URL=<endpoint-url> # e.g., https://my-resource.openai.azure.com/
VCAST_REQS2X_AZURE_OPENAI_DEPLOYMENT=<deployment-name> # e.g., my-gpt4o-deployment
VCAST_REQS2X_AZURE_OPENAI_MODEL_NAME=<model-name> # e.g., gpt-4o (the actual model name underlying a deployment)
```

**OpenAI:**

```bash
VCAST_REQS2X_OPENAI_API_KEY=<your-api-key>
VCAST_REQS2X_OPENAI_MODEL_NAME=<model-name> # e.g., gpt-4o
```

You can also optionally set `VCAST_REQS2X_OPENAI_BASE_URL` to point the API at someplace other than OpenAI's official servers.
This way LLM Providers with an OpenAI-compatible API such as Ollama or vLLM can be used. For instance to use a default local Ollama Provider,
configure `VCAST_REQS2X_OPENAI_BASE_URL` to `http://localhost:11434`.

**Anthropic:**

```bash
VCAST_REQS2X_ANTHROPIC_API_KEY=<your-api-key>
VCAST_REQS2X_ANTHROPIC_MODEL_NAME=<model-name> # e.g., claude-3-5-sonnet-20241022
```

**LiteLLM:**

```bash
VCAST_REQS2X_LITELLM_MODEL_NAME=<model-name>
```

The model name must include the provider prefix (e.g., `ollama/qwen3:30b-a3b`). Additional provider-specific environment variables may be required by LiteLLM itself, e.g., for Ollama LiteLLM expects `OLLAMA_API_BASE` to be set. For details on different providers refer to the [LiteLLM documentation](https://docs.litellm.ai/docs/providers).

**nele.ai:**

```bash
VCAST_REQS2X_NELE_API_KEY=<your-bearer-token>
VCAST_REQS2X_NELE_BASE_URL=<endpoint-url> # e.g., https://api.aieva.io/api/v1
VCAST_REQS2X_NELE_MODEL_NAME=<model-name> # e.g., azure-gpt-4.1
```

Requests go to nele.ai's **synchronous** endpoint (`/chat-completion-sync`) and its
flat response is mapped back to OpenAI shape automatically. The base URL may include
a path prefix (e.g. `.../api/v1`); only the trailing `chat/completions` segment is
rewritten.

If nele.ai rejects structured outputs, enable JSON compatibility mode with
`VCAST_REQS2X_MODEL_COMPATIBILITY_MODE=1`.

### Configuration Files

Instead of setting environment variables directly, you can use a configuration file in `.env` format:

```bash
VCAST_REQS2X_CONFIG_PATH=/path/to/config.env
```

The configuration file contains the same variables:

```bash
VCAST_REQS2X_AZURE_OPENAI_API_KEY=your-key-here
VCAST_REQS2X_AZURE_OPENAI_API_VERSION=2024-02-15-preview
VCAST_REQS2X_AZURE_OPENAI_BASE_URL=https://your-resource.openai.azure.com/
VCAST_REQS2X_AZURE_OPENAI_DEPLOYMENT=your-deployment
VCAST_REQS2X_AZURE_OPENAI_MODEL_NAME=gpt-4
```

Every variable in the file must start with `VCAST_REQS2X_`, and a variable that
is already set in the real environment wins over the file's value.

To configure a role (see [Configuring Reasoning Models](#configuring-reasoning-models))
from its own file, use the role-scoped variant. The variables inside that file
are written *without* the role segment; Reqs2x inserts it when loading, so the
same file can serve either role:

```bash
VCAST_REQS2X_REASONING_MODEL_CONFIG_PATH=/path/to/reasoning.env
```

### Configuring Reasoning Models

For some operations Reqs2x tools profit from smarter but slower models (such as requirement decomposition as part of the test generation process).
By default Reqs2x tools use a single model for all tasks, however it is possible to specify an additional model that should handle more involved tasks instead. You can specify it by setting additional provider environment variables with the prefix `VCAST_REQS2X_REASONING_` instead of the default `VCAST_REQS2X_`, which will automatically enable Reqs2x to use this model for more involved tasks.

For example to use Claude Sonnet for the main tasks, but Claude Opus for involved tasks, you can use the following environment variables:

```bash
VCAST_REQS2X_ANTHROPIC_API_KEY=<your-api-key>
VCAST_REQS2X_ANTHROPIC_MODEL_NAME=claude-3-5-sonnet-20241022
VCAST_REQS2X_REASONING_ANTHROPIC_API_KEY=<your-api-key-again>
VCAST_REQS2X_REASONING_ANTHROPIC_MODEL_NAME=claude-opus-4-1-20250805
```

### Response Language

By default, generated requirements and test descriptions are in English. To use a different language, set:

```bash
VCAST_REQS2X_RESPONSE_LANGUAGE=<language-code>
```

Supported language codes include: `en`, `de`, `fr`, `es`, `ch`, `jp`, and many others.

### Request Rate Limit

Reqs2x tools start at 300 outgoing LLM requests per minute and slow down from
there if the endpoint says it cannot keep up, so the cap does not have to match
your provider exactly. To raise or lower where it starts, set:

```bash
VCAST_REQS2X_REQUESTS_PER_MINUTE=<positive-integer>
```

For example, `VCAST_REQS2X_REQUESTS_PER_MINUTE=120` starts at 120 requests per minute. This is a ceiling, not a fixed rate: requests are never sent faster than this, and are paced more slowly while the endpoint is refusing them. The rate is enforced continuously rather than in one burst, so a large batch is spread out instead of being sent all at once, and retries are paced like any other request. Pacing never drops below 30 per minute, or below the value you set here if that is lower than 30.

### Additional model configuration

When Reqs2x sends requests to a model provider, it carefully chooses sensible defaults for many parameters (such as maximum output length, temperature, etc.). However sometimes these defaults are not sufficient or result in deteriorated performance. One prominent case is long processing times caused by models that reason by default (such as many Qwen models). For these cases Reqs2x offers lower level configuration variables to directly alter the request parameters sent to the model provider.

Specifically you can use either `VCAST_REQS2X_EXTRA_MODEL_PARAMS_TEMPLATE` for preconfigured settings for some common model provider issues, or `VCAST_REQS2X_EXTRA_MODEL_PARAMS_JSON` for direct control. Reach only for the latter if you need something the template does not cover.

#### Easy mode: templates

For the common "turn reasoning off" cases, pick a curated preset:

```bash
VCAST_REQS2X_EXTRA_MODEL_PARAMS_TEMPLATE=<template-name>
```

Available templates:

| Template name | When to use |
|---|---|
| `vllm-thinking-off` | You're hosting an OSS reasoning-capable model on vLLM (or another OpenAI-compatible server that honors chat-template kwargs). Disables the chat-template thinking flag — sends both `chat_template_kwargs.enable_thinking=false` (Qwen3, GLM-4.6) and `chat_template_kwargs.thinking=false` (DeepSeek-V3.1, IBM Granite 3.2); the chat template ignores whichever key it doesn't reference. Also applies Qwen3's officially recommended non-thinking sampling (`temperature=0.7`, `top_p=0.8`, `top_k=20`, `min_p=0`) — defensible defaults for the other covered families too. DeepSeek-R1 always thinks and isn't affected. |
| `gemini-reasoning-minimal` | You're using Google Gemini (2.5 or 3.x) via the OpenAI-compatible endpoint. Sends `reasoning_effort=minimal`, which is documented across the whole family — Gemini maps it per-model (1024-token thinking budget on 2.5, native "minimal" mode on Flash and Flash-Lite, "low" on 3.1 Pro). The full-disable `"none"` value only works on some 2.5 models and isn't included. |
| `gpt5-reasoning-minimal` | You're using OpenAI gpt-5 and want the smallest possible reasoning effort. Sends `reasoning_effort=minimal` — only accepted by gpt-5; o3/o4 reject `minimal` and require `low`/`medium`/`high`. |

If you need to differentiate the reasoning role (used internally for tasks like requirement decomposition), set the role-scoped variant in addition:

```bash
VCAST_REQS2X_EXTRA_MODEL_PARAMS_TEMPLATE=vllm-thinking-off                # main
VCAST_REQS2X_REASONING_EXTRA_MODEL_PARAMS_TEMPLATE=gpt5-reasoning-minimal # reasoning
```

**Warning** All templates currently included assume usage of the `openai` provider, i.e., usage of Gemini, etc. via the OpenAI-compatible API they provide. Usage of these templates with other model providers might break in unexpected ways. This is especially true with LiteLLM, as it uses complex logic internally to mangle and deal with different parameters.

#### Providers without templates

Not every provider has (or needs) a thinking-off template. The cases below are best handled either by leaving thinking-related params at their defaults, or by using the full-custom JSON form described in the next section:

* **Anthropic Claude 4.x:** extended thinking is opt-in and defaults to off — no template needed.
* **OpenAI o-series (o3, o4):** reasoning cannot be disabled — `low` is the floor.
* **Ollama:** the OpenAI-compatible endpoint does not reliably honor request-level thinking knobs (the equivalents of the vLLM template's signals tend to be silently dropped). Disable thinking *on the Ollama server side* by passing `--think=false` when launching the model — see the [Ollama thinking blog post](https://ollama.com/blog/thinking).

#### Full custom mode: JSON

For anything templates don't cover — Anthropic beta headers, custom sampling, a non-default `reasoning_effort`, opting into Claude extended thinking, etc. — pass a JSON blob directly via:

```bash
VCAST_REQS2X_EXTRA_MODEL_PARAMS_JSON='{
  "temperature": 0.6,
  "max_tokens": 16000,
  "top_p": 0.95,
  "extra_body": {"top_k": 20, "min_p": 0.0},
  "extra_headers": {"anthropic-beta": "interleaved-thinking-2025-05-14"}
}'
```

When both the template and the JSON are set, the template provides the base and the JSON is deep-merged on top — useful for picking a template and tweaking one or two values.

**Warning.** The JSON is passed straight to the underlying SDK. Reqs2x does not validate it against your provider — if you set a key the provider doesn't accept, you'll get a caller error (typically HTTP 400) at request time, not at configuration time. Stick to templates unless you know exactly which shape your provider expects.

#### A note on `max_tokens` / `max_completion_tokens`

Reqs2x picks a sensible `max_completion_tokens` default per internal call site — short tasks (summaries, verification checks) ask for hundreds of tokens, long tasks (test generation, tracing) ask for tens of thousands. You don't normally need to touch this.

Override only when a model needs more — most commonly when enabling thinking/reasoning, where the provider counts hidden reasoning tokens against the same budget. Setting `max_completion_tokens` (or `max_tokens` depending on your provider) in the JSON replaces the per-call defaults for **every** call site.

#### Worked example: two-model setup

Cheap main model + reasoning model for involved tasks like requirement decomposition:

```bash
# Main role: vLLM Qwen3 with thinking off
VCAST_REQS2X_OPENAI_BASE_URL=http://gpu-host:8000/v1
VCAST_REQS2X_OPENAI_API_KEY=EMPTY
VCAST_REQS2X_OPENAI_MODEL_NAME=Qwen/Qwen3-32B
VCAST_REQS2X_EXTRA_MODEL_PARAMS_TEMPLATE=vllm-thinking-off

# Reasoning role: Azure o4-mini with low reasoning effort
VCAST_REQS2X_REASONING_AZURE_OPENAI_API_KEY=<your-api-key>
VCAST_REQS2X_REASONING_AZURE_OPENAI_API_VERSION=2024-12-01-preview
VCAST_REQS2X_REASONING_AZURE_OPENAI_BASE_URL=https://your-resource.openai.azure.com/
VCAST_REQS2X_REASONING_AZURE_OPENAI_DEPLOYMENT=o4-mini
VCAST_REQS2X_REASONING_AZURE_OPENAI_MODEL_NAME=o4-mini
VCAST_REQS2X_REASONING_EXTRA_MODEL_PARAMS_JSON='{"reasoning_effort": "low"}'
```

## Source File Encoding

By default, when Reqs2x tools read user-supplied source files and existing test scripts, they optimistically try UTF-8 first and fall back to charset-normalizer detection if the UTF-8 decode fails. If you know your sources use a specific encoding and want to skip both steps, set:

```bash
VCAST_REQS2X_SOURCE_FILE_ENCODING=<encoding-name>
```

For example, `VCAST_REQS2X_SOURCE_FILE_ENCODING=cp1252` or `VCAST_REQS2X_SOURCE_FILE_ENCODING=gbk`. When set, the value is used directly to open the file; no UTF-8 attempt and no detection is performed.

## Test Case Timeout

When Reqs2x executes generated test cases against a VectorCAST environment to verify them, it sets VectorCAST's `TEST_CASE_TIMEOUT` option to limit how long a single test case may run. This prevents runaway execution caused by infinite loops or similar issues in the code under test. The default of **1 second** is intentionally tight for this reason.

If your test cases legitimately take longer — for example when executing on target hardware — increase the timeout:

```bash
VCAST_REQS2X_TESTCASE_TIMEOUT=5
```

The value is an integer number of seconds.

## Logging and Diagnostics

By default the tools print only user-facing progress and warnings. To capture a
full log for a support request or a post-mortem, write one to disk:

```bash
VCAST_REQS2X_LOG_TO_FILE=1
```

Each run then writes a JSON-lines log to `~/.reqs2x/logs/<tool>_<timestamp>.log`
(rotating at 10 MB, 5 backups). Point the logs somewhere else with:

```bash
VCAST_REQS2X_LOG_DIR=/path/to/logs
```

To raise the verbosity of what is printed to the console as well, set a
standard Python log level:

```bash
VCAST_REQS2X_LOG_LEVEL=DEBUG
```

!!! warning
    Logs written at `DEBUG` level contain your source code and requirements.
    Review them before sharing.

## llm2check

### Purpose

The `llm2check` tool validates that your LLM configuration is correct and usable by the other reqs2x tools. It verifies:

* All required environment variables are set
* The model supports necessary parameters (seed, response_format, max_completion_tokens, temperature)
* The model can be reached and responds correctly
* The model is capable of following structured output instructions correctly

### Usage

```bash
llm2check [--json]
```

**Example - Successful configuration:**

```bash
$ llm2check
The current LLM model configuration is usable.
```

**Example - Failed configuration:**

```bash
$ llm2check
The current LLM model configuration is NOT usable.
Problem: Could not determine supported parameters for model gpt-3.5-turbo for provider openai...
```

### Command-Line Options

| Option | Description |
|--------|-------------|
| `--json` | Output the result in JSON format |

**JSON Output Format:**

```json
{
  "usable": true,
  "problem": null
}
```

Or on failure:

```json
{
  "usable": false,
  "problem": "Test response content did not match expected values..."
}
```

## code2reqs

### Purpose

The `code2reqs` tool analyzes source code in a VectorCAST environment and generates requirements that describe the behavior of each function. It uses LLM analysis to decompose function implementations into testable requirements.

The tool can generate:

* **Low-level requirements (LLRs)**: Requirements derived directly from function implementations
* **High-level requirements (HLRs)**: Abstract requirements that group related low-level requirements by unit

### Usage

```bash
code2reqs [-e <environment>] [--export-csv <path>] [--export-excel <path>] [--export-repository <path>] [--generate-high-level-requirements]
```

**Example - Export to CSV:**

```bash
$ cd /path/to/environment
$ code2reqs --export-csv requirements.csv
```

**Example - Export to Requirements Gateway with HLRs:**

```bash
$ code2reqs -e TUTORIAL_C --export-repository /path/to/rgw --generate-high-level-requirements
```

### Command-Line Options

| Option | Description |
|--------|-------------|
| `-e, --environment <path>` | Path to the VectorCAST environment. If not specified, searches the current directory. |
| `--export-csv <path>` | Export requirements to a CSV file. |
| `--export-excel <path>` | Export requirements to an Excel file. |
| `--export-repository <path>` | Export requirements to a VectorCAST Requirements Gateway. |
| `--export-html <path>` | Export a pretty-printed HTML view of the requirements. |
| `--generate-high-level-requirements` | Additionally generate high-level requirements from low-level requirements. |
| `--incremental-export` | Write each requirement out as soon as it is generated instead of at the end. CSV export only. |

## panreq

### Purpose

The `panreq` tool converts requirements between different formats (CSV, Excel, or Requirements Gateway) and optionally infers traceability data that maps requirements to their corresponding code implementations. This tool is mainly used internally in the VSCode extension, but can be used explictly as a CLI, mainly to infer traceability on the main user facing format: RGW.

This is useful when you have existing requirements and want to establish traceability to your codebase without manually linking each requirement.

### Usage

```bash
panreq <source_path> <target_path> -t <format> [-f <format>] [-e <env_path>] [--infer-traceability]
```

The output format `-t` / `--to` is required; the input format is auto-detected
from the source file's extension unless you override it with `-f` / `--from`.
Both options also have the longer aliases `--target-format` and
`--source-format`.

**Example - Infer traceability inplace for RGW:**

```bash
$ panreq /path/to/rgw /path/to/rgw -t rgw -e TUTORIAL_C --infer-traceability
```

**Example - Convert CSV to Excel:**

```bash
$ panreq requirements.csv requirements.xlsx -t excel
```

**Example - Only infer traceability for requirements that are not fully traced yet:**

```bash
$ panreq /path/to/rgw /path/to/rgw -t rgw -e TUTORIAL_C --infer-traceability --only-untraced
```

**Example - Read from stdin and write JSON to stdout:**

```bash
$ cat requirements.csv | panreq - - --from csv --to json
```

### Command-Line Options

| Option | Description |
|--------|-------------|
| `source_path` | Path to the source requirements file, or `-` to read from stdin. |
| `target_path` | Path to save the converted/traced requirements, or `-` to write to stdout. |
| `-t, --to, --target-format <format>` | Output format: `csv`, `excel`, `rgw`, or `json` (required). |
| `-f, --from, --source-format <format>` | Input format: `csv`, `excel`, `rgw`, or `json`. Auto-detected from the file extension; required when reading from stdin. |
| `-e, --environment, --target-env <path>` | Path to the VectorCAST environment for traceability mapping. Auto-discovered when omitted and `--infer-traceability` is used. |
| `--infer-traceability` | Use the LLM to infer traceability from requirements to code. |
| `--only-untraced` | Only infer and change traceability for requirements with incomplete traceability (missing unit or function). Requirements that already have both a unit and a function are left unchanged. Requires `--infer-traceability`. |
| `--filters <values>...` | Untyped shorthand, matched exactly (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). Note that here `-f` is *not* a short form of `--filters`; it means `--from`. |
| `-r, --req <requirement-expression>` | Limit the export to the matching requirement keys (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-u, --unit <unit-expression>` | Limit the export to requirements traced to the matching units. |
| `-s, --subprogram <subprogram-expression>` | Limit the export to requirements traced to the matching subprograms. Combined with `--unit`, both must match. |
| `-F, --fixed-string-match` | Match the selector values literally instead of as regexes. |

!!! note
    Only `csv` and `json` can be read from stdin or written to stdout; `excel`
    and `rgw` need a real file.

    When the target format is `rgw` and an environment is given, the
    environment's requirements gateway is automatically set to the newly
    created one after a rebuild.

### Requirements Formats

The main user-facing format are requirement gateways (RGW), which can be created and worked with directly in VectorCAST. Reqs2x also supports CSV, Excel and JSON, mainly for internal use by the VSCode extension. The format of each is a list of records, where each record corresponds to a requirement and has the following fields:

| Field | Description |
|-------|-------------|
| `key` | Requirement Key. Unique within the set, and how you name a requirement to Reqs2x — `--filters`, delta detection and `TEST.REQUIREMENT_KEY` linkage all use it. |
| `id` | Requirement Identifier. A human-facing label. Carried through unchanged, and used to reference the requirement from generated coded tests. |
| `title` | Short requirement description |
| `description` | Long requirement description |
| `unit` (or `module` in Excel format) | Code unit this requirement describes (traceability information) |
| `function` | Function this requirement describes in the unit (traceability information) |

!!! note
    `key` and `id` are two separate fields. `code2reqs` writes the same value
    into both, which makes them look interchangeable, but a requirements set
    imported from a tracker usually has a distinct `key` (e.g. `K-001`) and
    `id` (e.g. `SRS-42`).

    Wherever you name a requirement *to* Reqs2x — `--filters` above all — it
    means the `key`. On the way out it depends on the target: script tests get
    a `TEST.REQUIREMENT_KEY` with the key, while generated coded tests
    reference the requirement by `id` in their `// vcast_reqs:` comment.

## reqs2tests

### Purpose

The `reqs2tests` tool generates VectorCAST test cases from requirements. Given a set of requirements with associated function/unit information, it uses LLM analysis to generate test cases that verify each requirement.

The tool produces standard VectorCAST `.tst` files that can be imported directly into your environment.

### Usage

```bash
reqs2tests <requirements_path> [-e <environment>] [--export-tst <path>] [--export-env] [options]
```

**Example - Generate tests from CSV:**

```bash
$ reqs2tests requirements.csv -e TUTORIAL_C --export-tst tests.tst
```

**Example - Generate tests from RGW:**

```bash
$ reqs2tests /path/to/rgw --export-tst tests.tst
```

**Example - Only generate tests for new or changed requirements:**

```bash
$ reqs2tests /path/to/rgw --export-env --only-delta
```

**Example - Blackbox-style testing:**

```bash
$ reqs2tests requirements.csv --export-tst tests.tst --no-func-defs
```

### Requirement Keys

When the target environment has a requirements gateway configured
(`VCAST_REPOSITORY`), generated tests are linked to their requirements via
`TEST.REQUIREMENT_KEY` entries **by default**. Without a gateway, the linkage
is stored as a plain reference in the test notes instead, because VectorCAST
only imports requirement keys for requirements that exist in the requirements
repository. Use `--requirement-keys` / `--no-requirement-keys` to override
this default explicitly.

### Delta Test Generation

Use `--only-delta` to keep an existing test suite in sync with your
requirements without regenerating everything. It generates tests only for the
requirements that need them:

- requirements that don't have a test yet, and
- requirements that have changed since their test was generated.

Requirements whose tests are already up to date are left untouched, so a
delta run is much faster and cheaper than a full regeneration. Existing tests
for changed requirements are kept alongside the new ones — review them and
remove any that no longer apply.

`--only-delta` requires the environment to have a requirements gateway.

### Command-Line Options

| Option | Description |
|--------|-------------|
| `requirements_path` | Path to requirements (CSV, Excel, or RGW). |
| `-e, --environment <path>` | Path to the VectorCAST environment. |
| `--export-tst <path>` | Path to write the generated test script. |
| `--export-env` | Import generated tests directly into the environment. |
| `-f, --filters <values>...` | Untyped shorthand, matched exactly: each value is tried against key, unit and subprogram (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-r, --req <requirement-expression>` | Limit test generation to the matching requirement keys (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-u, --unit <unit-expression>` | Limit test generation to requirements traced to the matching units. |
| `-s, --subprogram <subprogram-expression>` | Limit test generation to requirements traced to the matching subprograms. Combined with `--unit`, both must match. |
| `-F, --fixed-string-match` | Match the selector values literally instead of as regexes. |
| `--only-delta` | Only generate tests for requirements that have no test in the environment yet **or** that changed since their tests were created (see "Delta Test Generation"). Requires the environment to have a requirements gateway. |
| `--retries <n>` | Number of retries for test generation (default: 2). |
| `--batched / --no-batched` | Enable/disable batched test generation (default: enabled). |
| `--batch-size <n>` | Maximum requirements per batch (default: 4). |
| `--allow-partial / --no-allow-partial` | Allow partial test generation (default: enabled). |
| `--coded` | Generate coded tests (vUnit C++ test code) instead of regular `.tst` test cases (default: disabled). Requires the environment to have coded-test support enabled (`VCAST_CODED_TESTS_SUPPORT`); C/C++ only. Only batched mode is supported, and UUT stubs cannot be disabled. `--effort high` is ignored (with a warning). `--export-tst` writes a `.tst` referencing one generated `.cpp` file per unit. |
| `--effort <low\|medium\|high>` | How much work to invest per requirement (default: `medium`). `low` skips all test execution and example test generation: fastest, but tests are not run, validated, or error-corrected, and partial test marking is disabled (correct test case syntax is still enforced). `medium` executes each generated test and iteratively corrects errors. `high` additionally has a model review each passing test for effects the requirement demands but the test does not check (outputs, calls that must or must not happen, values at a particular moment) and revises the test when it finds some; it works best together with flow assertions, which let a test check calls. `high` also lets a test check a stub parameter at particular calls only: VectorCAST compares an expected value on a stub's parameter at every call, so where the function under test may call a stub more than once (from several places, or in a loop), the model may name the calls it means by the value another parameter of that call has (e.g. the call whose `event` is `OVERHEAT`), by position (first, last, or n-th call), or both, or check only that some call passes the value; one run of the test finds which calls those are. The test's notes list each such check and the calls it is checked at; a check that cannot be placed (no call matches, the stub is not called, the run is cut off, …) is left out and the test is marked partial (dropped with `--no-allow-partial`), with the reason in its notes; a name VectorCAST does not know is fed back for correction like any other line, and a test still carrying one is dropped. Higher effort increases generation time and token usage. |
| `--fast` | Deprecated: same as `--effort low` (prints a warning). Cannot be combined with another `--effort` level. |
| `--flow-assertions / --no-flow-assertions` | Let a generated test assert which subprograms the requirement says get called, on top of its value checks (default: enabled). The model states only what the requirement is about — which callees must be called, which must not, and their relative order — and the complete call sequence VectorCAST compares is recorded from the test's own run and written as a `TEST.FLOW` block only if it satisfies that. A test whose run contradicts the assertion is marked partial and says why in its notes. Ignored under `--fast`, which skips the execution the sequence is recorded from. |
| `--requirement-decomposition / --no-requirement-decomposition` | Decompose requirements before generating tests (default: enabled). |
| `--requirement-keys / --no-requirement-keys` | Generate `TEST.REQUIREMENT_KEY` entries for RGW linkage (default: enabled when the environment has a requirements gateway, disabled otherwise). |
| `--func-defs / --no-func-defs` | Include function definitions in context (default: enabled). Disable for blackbox-style testing. |
| `--deduplicate / --no-deduplicate` | Remove semantically duplicate tests (default: enabled). |
| `--incremental-export` | Write each test out as soon as it is generated instead of at the end. Disables deduplication. |
| `--allow-uut-stubs / --no-allow-uut-stubs` | Allow stubbing of UUT functions (default: enabled). |
| `--test-examples / --no-test-examples` | Include example test cases in the LLM context (default: enabled). |
| `--test-examples-sources <source>...` | Where example tests come from, in priority order. Each source is either a keyword — `environment` (tests already loaded in the environment) or `generated` (ATG/basis-path tests) — or a path to a VectorCAST `.tst` file (default: `environment generated`). Has no effect unless `--test-examples` is set. |
| `--max-test-examples <n>` | Maximum number of example test cases to include in the LLM context (default: 3). Set to `0` to disable examples. |

## reqs2check

### Purpose

The `reqs2check` tool checks an existing set of requirements against the code
that implements them. For each function it compares the requirements traced to
that function with the function's actual behaviour and reports the
discrepancies — behaviour the requirements do not describe, and requirements
the code does not implement. Nothing is modified; the tool only reports.

It is a quick heuristic: the comparison is done by an LLM, so it can miss
discrepancies and report ones that are not real. Treat the findings as leads to
check rather than a verdict. Because it is much cheaper than generating a full
test suite, it is a useful pass to run *before* `reqs2tests`, to catch
requirements that have drifted from the code before writing tests against them.

### Usage

```bash
reqs2check <requirements> [-e <environment>] [-f <filters>...] [--check-unmapped] [--json]
```

Each reported function is printed with the requirements traced to it and the
findings against it, in a linting-tool style:

```
[ FAIL ] <function> (<unit>):
  Requirements:
    <key>: <description>
  Findings:
    - [<kind>] (<requirement key>) <description>
```

A finding's `kind` is one of `violation` (the code contradicts a requirement),
`undocumented` (the code does behaviour no requirement describes), or `missing`
(a requirement the code does not implement).

By default only functions with findings are printed, so a clean run produces no
output; `--no-failures-only` also prints the others, marked `[ PASS ]`.

### Command-Line Options

| Option | Description |
|--------|-------------|
| `requirements` | Path to the requirements (CSV, Excel, JSON, or RGW). |
| `-e, --environment <path>` | Path to the VectorCAST environment. Auto-discovered if not specified. |
| `-f, --filters <values>...` | Untyped shorthand, matched exactly: each value is tried against key, unit and subprogram (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-r, --req <requirement-expression>` | Limit the check to the matching requirement keys (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-u, --unit <unit-expression>` | Limit the check to requirements traced to the matching units. |
| `-s, --subprogram <subprogram-expression>` | Limit the check to requirements traced to the matching subprograms. Combined with `--unit`, both must match. |
| `-F, --fixed-string-match` | Match the selector values literally instead of as regexes. |
| `--check-unmapped` | Also check functions that have no requirements traced to them. |
| `--json` | Output the findings as JSON instead of the human-readable listing. |
| `--failures-only` / `--no-failures-only` | Show only the functions with findings (the default), or every checked function. |

## Selecting a Subset of Requirements

`reqs2tests`, `reqs2check`, `tests2check` and `panreq` can all work on part of a
requirements set; `tests2check` then checks the tests linked to the selected
requirements. The selectors take the same shape as `atg`'s `-u` / `-s`: one value per
flag, holding a `;`-separated list whose elements are regexes matched against
the *whole* name.

| Option | Selects by |
|---|---|
| `-r, --req <requirement-expression>` | requirement key |
| `-u, --unit <unit-expression>` | the unit a requirement is traced to |
| `-s, --subprogram <subprogram-expression>` | the subprogram a requirement is traced to |
| `-F, --fixed-string-match` | match the values literally instead of as regexes |

Values within one option are OR'd and different options are AND'd, so the
selectors narrow the way `clicast -u <unit> -s <subprogram>` does. With no
option at all, everything is processed.

```bash
# Every requirement in unit manager
reqs2tests requirements.csv -u manager --export-tst tests.tst

# Only ClearTable's, and only if it is in unit manager
reqs2tests requirements.csv -u manager -s Manager::ClearTable --export-tst tests.tst

# Two subprograms, either one
reqs2tests requirements.csv -s 'Manager::ClearTable;Manager::GetCheckTotal' --export-tst tests.tst

# A whole family of requirement keys
reqs2tests requirements.csv --req 'FR-12\..*' --export-tst tests.tst
```

Because the expression is anchored, `-u manag` does **not** match unit
`manager` — write `-u 'mana.*'`. Pass `-F` when a name contains regex
metacharacters you want taken literally; an expression that is not valid regex
is reported as an error before the run starts.

Unit and subprogram names follow the language's rules: Ada is case-insensitive,
so `-u manager` and `-u MANAGER` both match an Ada unit `MANAGER`, while C and
C++ names must match exactly. Requirement keys are opaque strings, never
identifiers, so `--req` is always case-sensitive.

Determining those rules requires a built environment. `reqs2tests` and
`reqs2check` always have one; `panreq` discovers one when `-u` or `-s` is used
without `-e`, and reports an error if it cannot. `--req` needs no environment.

### The untyped shorthand

`--filters` (`-f`, except in `panreq` where `-f` is the short form of `--from`)
predates the typed selectors and is unchanged: it takes any number of values,
matches them **exactly** — never as regexes — and tries each against the key,
the unit and the subprogram, keeping the requirement on any hit. It cannot
express "the *unit* named X" when a unit and a subprogram share a name, so
prefer `-u` / `-s` when that matters.

The two families match by different rules, so a command may use one or the
other, not both: `--filters` together with `--req`, `--unit` or `--subprogram`
is an error.

Note that `--filters` takes any number of values, so it cannot directly precede
the requirements path: put the path first, or separate the two with `--`. The
typed selectors take exactly one value each and are free of that problem.

A selector that matches nothing is not an error — the run just does no work.

## tests2check

### Purpose

The `tests2check` tool audits an existing VectorCAST test suite. For every test
case linked to a requirement it decides whether the test checks that
requirement: it runs the code that implements the requirement, and one of its
assertions checks the outcome. It is a review aid for spotting tests that are
traced to a requirement but do not genuinely verify it.

For each test case it:

* executes the test, replacing its results in the environment, and reads the
  requirement keys linked to it (via `TEST.REQUIREMENT_KEY`), its notes, inputs
  and `TEST.EXPECTED` assertions, and the coverage it achieved;
* maps those requirements to the code that implements them (the same
  requirement-to-code tracing used elsewhere in the suite); and
* reports `[ PASS ]` or `[ FAIL ]`, then the test's `Requirements`, each with its
  own verdict and labelled blocks for the `Checked behavior`, the `Explanation`
  and the assertions it is `Checked by`, then its `Coverage`, in the same shape
  as `reqs2check` reports a function. A test linked to several requirements is
  judged on each one's code and passes only if it passes for each. By default
  only failing tests are shown; `--no-failures-only` shows every test.

Requirements are read from the requirements source you pass in; the
test-to-requirement links and the coverage come from the environment.
Line numbers in the `--json` output (`lines`, `core_lines`, `ran_lines` and the
actual coverage) are 0-based; the text report shows them 1-based.

### Usage

```bash
tests2check <requirements_source> [-e <environment>] [-f <values>...]
            [-r <requirement-expression>] [-u <unit-expression>]
            [-s <subprogram-expression>] [-t <test-expression>] [-F]
            [--json] [--failures-only | --no-failures-only]
            [--annotate-tst <path>]
```

**Example - Check all tests in an auto-discovered environment:**

```bash
$ tests2check requirements.csv
```

**Example - Check the tests of one subprogram, or a single test:**

```bash
$ tests2check requirements.csv -e TUTORIAL_C -u manager -s Place_Order
$ tests2check requirements.csv -e TUTORIAL_C -t PLACE_ORDER.001 -F
```

**Example - Machine-readable output:**

```bash
$ tests2check /path/to/rgw --json
```

### Command-Line Options

| Option | Description |
|--------|-------------|
| `requirements_source` | Path to the requirements (JSON, CSV, Excel, or RGW directory). |
| `-e, --environment <path>` | Path to the VectorCAST environment. Auto-discovered if not specified; errors if zero or more than one environment is found. |
| `-f, --filters <values>...` | Untyped shorthand, matched exactly: each value is tried against key, unit and subprogram (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-r, --req <requirement-expression>` | Limit the check to the tests linked to the matching requirement keys (see [Selecting a Subset of Requirements](#selecting-a-subset-of-requirements)). |
| `-u, --unit <unit-expression>` | Limit the check to requirements traced to the matching units. |
| `-s, --subprogram <subprogram-expression>` | Limit the check to requirements traced to the matching subprograms. Combined with `--unit`, both must match. |
| `-t, --test <test-expression>` | Limit the check to the matching test names (`;`-separated; each a regex matching the whole name unless `-F` is given). |
| `-F, --fixed-string-match` | Match the selector values literally instead of as regexes. |
| `--json` | Emit each test's verdict, its requirements (each with its verdict, checked behavior, explanation and checking assertions) and expected/actual coverage as JSON instead of the annotated text report. |
| `--failures-only` / `--no-failures-only` | Show only the failing tests (the default), or every checked test. |
| `--annotate-tst <path>` | Add the verdict and explanation to the `TEST.NOTES` of the tests in this existing script, for review. Notes only; the file is patched in place and not imported into the environment. |

### Verdict

**What is checked.** If the test's notes name a part of the requirement ("This
test validates that …"), the LLM copies that part out of the requirement and only
it is checked; whatever else the notes say is ignored. If the notes are too thin
or name no part of it, the whole requirement is, with a warning, and `Checked
behavior` says why; a `PASS` then means the test checks *some* behavior of the
requirement, not necessarily the intended one. A test linked to several
requirements is checked this way against each of them and passes only if it
passes for each. So richer test descriptions produce sharper verdicts.

**PASS or FAIL.** The verdict is decided from the code that implements the
target (without the setup leading to it) and the test's assertions:

| Verdict | When |
|---------|------|
| `PASS` | The test runs the implementing code and one of its assertions checks the outcome. |
| `FAIL` | The test could not be executed, the implementing code could not be found, the test does not run it, or no assertion checks the outcome. The explanation starts with which. |

Besides tracing the code, the LLM is asked which part of the requirement the
notes name and, only when the test runs the implementing code, which assertions
check the outcome.

**Coverage view.** Each source line is marked as expected (`E`: the implementing
code and the setup leading to it), run (`A`), or both (`EA`). A line counts as
run when its VectorCAST statement ran, so a `case` label, which VectorCAST never
marks, counts when the statement after it ran. Only the implementing code decides
the verdict.

#### Persisting the verdict into `TEST.NOTES`

`--annotate-tst <path>` writes the verdict and explanation into `TEST.NOTES` of your
**script file**, always between clearly labelled **AI-generated** markers and
below your own notes:

```
<your original notes, preserved verbatim>
--- BEGIN AI-GENERATED REQUIREMENTS CHECK (tests2check) ---
AI-generated requirements check by tests2check. Review before relying on it.

Verdict: PASS
Requirements:
  [ PASS ] <key>: <requirement text>
    Checked behavior:
      "<the part of the requirement the test's notes name>"
    Explanation:
      <why the test passes or fails>
    Checked by:
      - <assertion>
--- END AI-GENERATED REQUIREMENTS CHECK (tests2check) ---
```

Writing is **idempotent**: a later run replaces the block rather than stacking a
second one, and your own notes are always preserved. On the next run the block
is stripped back out before the notes are read, so the tool
never grades its own previous output. Only notes change: `TEST.NEW` and every
other line are untouched, and the script is not imported into the environment,
so the AI text is reviewed before it becomes part of it. A judged test that is
not present in the script is reported, not silently skipped. Tests are found by
name; when a name repeats (VectorCAST makes test names unique only per
subprogram), by unit and subprogram as well, and a test that still can't be told
apart is reported rather than guessed.

```bash
# 1. Annotate your source script; it is not imported into the environment.
$ tests2check requirements.csv -e TUTORIAL_C --annotate-tst ./tests/TUTORIAL_C.tst

# 2. Review the AI-generated blocks in ./tests/TUTORIAL_C.tst, edit/delete as
#    you see fit, and commit. Your build re-imports the script as usual.
```

## Workflow Examples

### Generate Requirements and Tests from Code

This workflow generates requirements from existing code, then generates tests from those requirements:

```bash
# 1. Validate LLM configuration
llm2check

# 2. Generate requirements from code
cd /path/to/my_environment
code2reqs --export-csv generated_reqs.csv

# 3. Generate tests from requirements
reqs2tests generated_reqs.csv --export-tst generated_tests.tst

# 4. Import tests into VectorCAST
clicast -e MY_ENV test script run generated_tests.tst
```

### Generate Tests from Existing Requirements

This workflow uses existing requirements (e.g., from a requirements management tool and manually converted to the Reqs2x CSV format) to generate tests:

```bash
# 1. Validate LLM configuration
llm2check

# 2. Infer traceability for existing requirements
panreq existing_reqs.csv traced_reqs.csv --target-format csv --target-env MY_ENV --infer-traceability

# 3. Generate tests from traced requirements
reqs2tests traced_reqs.csv --export-tst tests.tst

# 4. Import tests into VectorCAST
clicast -e MY_ENV test script run tests.tst
```

### Requirements Gateway Integration

For integration with VectorCAST Requirements Gateway:

```bash
# 1. Generate requirements and export to RGW
code2reqs -e MY_ENV --export-repository /path/to/rgw

# 2. Generate tests with requirement keys for traceability
reqs2tests /path/to/rgw --export-tst tests.tst --requirement-keys

# 3. Import tests (traceability maintained via TEST.REQUIREMENT_KEY)
clicast -e MY_ENV test script run tests.tst
```
