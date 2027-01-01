<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import Modal from 'bootstrap/js/dist/modal'

const props = defineProps({ title:String, back:Boolean, wide:Boolean })
const emit = defineEmits(['closed','back'])
const element = ref(null)
let popup, opener

function beforeHide(event) {
  if (props.back) {
    event.preventDefault()
    emit('back')
  } else if (element.value.contains(document.activeElement)) {
    document.activeElement.blur()
  }
}
function hidden() { emit('closed') }

onMounted(() => {
  opener = document.activeElement
  popup = new Modal(element.value)
  element.value.addEventListener('hide.bs.modal',beforeHide)
  element.value.addEventListener('hidden.bs.modal',hidden)
  popup.show(opener)
})

// The settings and clear-history views share one backdrop and focus trap.
watch(() => props.title, () => {
  popup.handleUpdate()
  element.value.focus()
}, {flush:'post'})

onBeforeUnmount(() => {
  element.value.removeEventListener('hide.bs.modal',beforeHide)
  element.value.removeEventListener('hidden.bs.modal',hidden)
  // Confirming an action can unmount the modal before Bootstrap dismisses it.
  if (element.value.contains(document.activeElement)) document.activeElement.blur()
  popup.hide()
  popup.dispose()
  opener?.focus({preventScroll:true})
})
</script>

<template>
  <div class="modal" tabindex="-1" aria-labelledby="dialog-title" ref="element">
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable" :class="{'track-dialog':wide}">
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="modal-title" id="dialog-title">{{title}}</h2>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="关闭"></button>
        </div>
        <div class="modal-body" :key="title"><slot/></div>
        <div class="modal-footer" v-if="$slots.footer"><slot name="footer"/></div>
      </div>
    </div>
  </div>
</template>
