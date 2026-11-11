<!-- gitPush 设置弹窗「AI」分区：供应商 / 模型 / 密钥 / 自定义端点 / 思考模式（改动即时保存并生效） -->
<template>
  <section class="gp-set-section gp-ai-section">
    <!-- 说明："密钥仅加密保存在本机，供生成提交信息与 AI 分析使用" -->
    <div class="gp-set-hint">
      {{ i18n.aiSettingsHint }}
    </div>

    <!-- ── 供应商 ── -->
    <div class="gp-ai-field">
      <label class="gp-ai-label">{{ i18n.aiApiProvider }}</label>
      <Select
        class="gp-ai-select"
        :model-value="form.provider"
        :options="providerOptions"
        :aria-label="i18n.aiApiProvider"
        @update:model-value="onProviderChange"
      />
    </div>

    <!-- ── 模型 ──
         自定义供应商没有候选清单，直接输入模型名；
         内置供应商给「常用 / 全部 / 自定义模型」分组下拉。 -->
    <div class="gp-ai-field">
      <label class="gp-ai-label">{{ i18n.aiModel }}</label>
      <template v-if="form.provider === 'custom'">
        <Input
          :model-value="form.customModel"
          size="xsmall"
          :placeholder="i18n.aiCustomModelPlaceholder"
          @update:model-value="onCustomModelInput"
        />
        <div class="gp-ai-desc">{{ i18n.aiCustomModelDesc }}</div>
      </template>
      <template v-else>
        <Select
          v-if="form.model !== 'custom'"
          class="gp-ai-select"
          :model-value="form.model"
          :options="modelOptions"
          :aria-label="i18n.aiModel"
          @update:model-value="onModelChange"
        />
        <Input
          v-else
          :model-value="form.customModel"
          size="xsmall"
          :placeholder="i18n.aiCustomModelPlaceholder"
          @update:model-value="onCustomModelInput"
        />
        <div
          v-if="form.model === 'custom'"
          class="gp-ai-desc"
        >
          {{ i18n.aiCustomModelDesc }}
        </div>
      </template>
    </div>

    <!-- ── 思考模式（仅 DeepSeek 有该能力，其他供应商不显示，避免无效开关）── -->
    <div
      v-if="form.provider === 'deepseek'"
      class="gp-ai-field"
    >
      <label class="gp-ai-label">{{ i18n.aiThinkingMode }}</label>
      <div class="gp-ai-inline">
        <Switch
          :model-value="form.enableThinking"
          @update:model-value="onThinkingChange"
        />
        <!-- 状态文案："已开启" / "已关闭" -->
        <span class="gp-ai-inline-text">{{ form.enableThinking ? i18n.aiThinkingOn : i18n.aiThinkingOff }}</span>
      </div>
      <div class="gp-ai-desc">{{ i18n.aiThinkingDesc }}</div>
    </div>

    <!-- ── API 密钥（按供应商分别存储，切换供应商不丢已填的 key）── -->
    <div class="gp-ai-field">
      <label class="gp-ai-label">{{ i18n.aiApiKey }}</label>
      <div class="gp-ai-key-row">
        <Input
          :model-value="form.apiKey"
          :type="keyVisible ? 'text' : 'password'"
          size="xsmall"
          :placeholder="i18n.aiApiKeyPlaceholder"
          @update:model-value="onApiKeyInput"
        />
        <Button
          variant="ghost"
          size="xsmall"
          dense
          :icon="keyVisible ? 'eyeOff' : 'eye'"
          :icon-size="14"
          :title="keyVisible ? i18n.aiHideKey : i18n.aiShowKey"
          :aria-label="keyVisible ? i18n.aiHideKey : i18n.aiShowKey"
          @click="keyVisible = !keyVisible"
        />
      </div>
      <div class="gp-ai-desc">{{ i18n.aiApiKeyDesc }}</div>
    </div>

    <!-- ── 自定义端点（仅自定义供应商）── -->
    <div
      v-if="form.provider === 'custom'"
      class="gp-ai-field"
    >
      <label class="gp-ai-label">{{ i18n.aiCustomEndpoint }}</label>
      <Input
        :model-value="form.customEndpoint"
        size="xsmall"
        placeholder="https://api.example.com/v1"
        @update:model-value="onEndpointInput"
      />
      <div class="gp-ai-desc">{{ i18n.aiCustomEndpointDesc }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
// AI 分区：读写 host/settings 的 ai* 字段（与思源插件同名，aiApi.getApiConfigFromPlugin 零改动可用）。
// 文本项 400ms 防抖落盘（每次保存要走一遍 AES 加密 + 写文件），切换供应商/开关等离散操作立即落盘。
import type { TimerHandle } from "@/utils/timerRegistry"
import {
  computed,
  onUnmounted,
  reactive,
  ref,
} from "vue"
import { showMessage } from "siyuan"
import { getSettings, saveSettings } from "@host/settings"
import Button from "@/components/Button.vue"
import Input from "@/components/Input.vue"
import Select from "@/components/Select.vue"
import Switch from "@/components/Switch.vue"
import { TimerRegistry } from "@/utils/timerRegistry"
import {
  getDefaultModel,
  PROVIDER_MAP,
  PROVIDERS,
} from "./ai/providers"

const props = defineProps<{
  i18n: Record<string, any>
}>()

const i18n = computed(() => props.i18n)

/** 文本输入落盘防抖窗口 */
const SAVE_DEBOUNCE_MS = 400

const timers = new TimerRegistry()
let saveHandle: TimerHandle | null = null

/** 密钥是否明文显示 */
const keyVisible = ref(false)

const saved = getSettings()

/** 表单副本：不直接改 getSettings() 的缓存对象，避免保存失败时内存与磁盘不一致 */
const form = reactive({
  provider: saved.aiApiProvider || "tongyi",
  model: saved.aiModel || "",
  customModel: saved.aiCustomModel || "",
  apiKey: saved.aiApiKeys[saved.aiApiProvider] || saved.aiApiKey || "",
  customEndpoint: saved.aiCustomEndpoint || "",
  enableThinking: saved.aiEnableThinking ?? false,
})

/** 供应商下拉选项（标签走 i18n，缺失回退中文名） */
const providerOptions = computed(() =>
  PROVIDERS.map((p) => ({
    value: p.id,
    label: props.i18n[p.i18nKey] || p.fallbackName,
  })),
)

/** 模型下拉选项：常用分组 + 全部分组 + 末尾「自定义模型」 */
const modelOptions = computed(() => {
  const models = PROVIDER_MAP[form.provider]?.models
  const list: Array<
    | { isGroup: true, label: string, options: { value: string, label: string }[] }
    | { value: string, label: string }
  > = []
  if (models && models.common.length > 0) {
    list.push({
      isGroup: true,
      label: props.i18n.aiCommonModels,
      options: models.common,
    })
  }
  if (models && models.all.length > 0) {
    list.push({
      isGroup: true,
      label: props.i18n.aiAllModels,
      options: models.all,
    })
  }
  list.push({ value: "custom", label: props.i18n.aiCustomModelOption })
  return list
})

/** 当前表单对应的完整补丁（aiApiKeys 由 saveSettings 做浅合并，只需带当前供应商） */
function buildPatch() {
  return {
    aiApiProvider: form.provider,
    aiModel: form.model,
    aiCustomModel: form.customModel,
    aiCustomEndpoint: form.customEndpoint,
    aiEnableThinking: form.enableThinking,
    aiApiKeys: { [form.provider]: form.apiKey },
  }
}

/** 立即落盘 */
function flushSave(extra?: Record<string, unknown>): void {
  timers.clear(saveHandle)
  saveHandle = null
  void saveSettings({ ...buildPatch(), ...extra }).then((ok) => {
    if (!ok) showMessage(props.i18n.aiSaveFailed, 4000, "error")
  })
}

/** 防抖落盘（连续输入时合并成一次加密写盘） */
function scheduleSave(): void {
  timers.clear(saveHandle)
  saveHandle = timers.setTimeout(() => {
    saveHandle = null
    void saveSettings(buildPatch()).then((ok) => {
      if (!ok) showMessage(props.i18n.aiSaveFailed, 4000, "error")
    })
  }, SAVE_DEBOUNCE_MS)
}

/** 切换供应商：先存旧供应商的 key，再切到新供应商并回填它自己的 key 与默认模型 */
function onProviderChange(value: string | number | boolean | null): void {
  const next = value === null ? "" : String(value)
  if (!next || next === form.provider) return

  const prevProvider = form.provider
  const prevKey = form.apiKey
  // 先同步内存表单，再一次性落盘（避免防抖队列里的旧 provider 覆盖新值）
  form.provider = next
  form.model = getDefaultModel(next)
  form.apiKey = getSettings().aiApiKeys[next] || ""
  flushSave({
    aiApiKeys: { [prevProvider]: prevKey },
  })
}

function onModelChange(value: string | number | boolean | null): void {
  form.model = value === null ? "" : String(value)
  flushSave()
}

function onCustomModelInput(value: string | number | null): void {
  form.customModel = value === null ? "" : String(value)
  scheduleSave()
}

function onApiKeyInput(value: string | number | null): void {
  form.apiKey = value === null ? "" : String(value)
  scheduleSave()
}

function onEndpointInput(value: string | number | null): void {
  form.customEndpoint = value === null ? "" : String(value)
  scheduleSave()
}

function onThinkingChange(value: boolean): void {
  form.enableThinking = value
  flushSave()
}

onUnmounted(() => {
  // 卸载时把还没落盘的输入补存一次，避免切走分区就丢密钥
  if (saveHandle !== null) {
    timers.clear(saveHandle)
    saveHandle = null
    void saveSettings(buildPatch())
  }
  timers.clearAll()
})
</script>

<style lang="scss">
@use "../../../styles/AiSettingsSection.scss";
</style>
