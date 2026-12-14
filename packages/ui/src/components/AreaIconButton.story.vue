<script setup lang="ts">
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaIconButton from './AreaIconButton.vue';
</script>

<template>
  <Story title="Icon button">
    <Variant title="States">
      <StoryMatrix v-slot="{ t }">
        <div class="flex flex-wrap gap-2">
          <AreaIconButton icon="close" :label="t.close" />
          <AreaIconButton icon="settings" :label="t.save" />
          <AreaIconButton icon="close" :label="t.close" disabled />
          <div class="rounded-small bg-error-container p-1 text-on-error-container">
            <AreaIconButton icon="close" :label="t.close" tone="inherit" />
          </div>
        </div>
      </StoryMatrix>
    </Variant>
  </Story>
</template>
