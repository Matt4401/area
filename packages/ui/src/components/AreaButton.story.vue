<script setup lang="ts">
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaButton from './AreaButton.vue';
</script>

<template>
  <Story title="Button">
    <Variant title="Variants">
      <StoryMatrix v-slot="{ t }">
        <div class="flex flex-wrap gap-2">
          <AreaButton>{{ t.save }}</AreaButton>
          <AreaButton variant="tonal">{{ t.save }}</AreaButton>
          <AreaButton variant="outlined">{{ t.cancel }}</AreaButton>
          <AreaButton variant="text">{{ t.cancel }}</AreaButton>
          <AreaButton disabled>{{ t.save }}</AreaButton>
        </div>
      </StoryMatrix>
    </Variant>
  </Story>
</template>
