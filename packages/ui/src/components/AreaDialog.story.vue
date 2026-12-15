<script setup lang="ts">
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaButton from './AreaButton.vue';
import AreaDialog from './AreaDialog.vue';
</script>

<template>
  <Story title="Dialog">
    <Variant title="Confirm">
      <StoryMatrix v-slot="{ t }">
        <AreaDialog :title="t.deleteTitle" :description="t.deleteBody" :close-label="t.close">
          <template #trigger>
            <AreaButton variant="tonal">{{ t.delete }}</AreaButton>
          </template>
          <template #actions="{ close }">
            <AreaButton variant="text" @click="close">{{ t.cancel }}</AreaButton>
            <AreaButton @click="close">{{ t.delete }}</AreaButton>
          </template>
        </AreaDialog>
      </StoryMatrix>
    </Variant>
  </Story>
</template>
