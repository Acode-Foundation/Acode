#include <assert.h>
#include <stdio.h>
#include "emu/arch/arm64/decode.h"

static void *translate(struct mmu *mmu, addr_t addr, int type);
extern void c_ic_ivau(struct tlb *tlb, addr_t addr);

static struct tlb tlb;
static uint8_t memory[2 * PAGE_SIZE];
static page_t invalidated_page = BAD_PAGE;
volatile addr_t g_watch_page_val;

int main(void) {
    struct mmu_ops ops = {.translate = translate};
    struct mmu mmu = {.ops = &ops};
    tlb_refresh(&tlb, &mmu);

    const addr_t code = PAGE_SIZE + 16;
    addr_t pc = code;
    uint32_t instruction;
    assert(arm64_read_insn(&pc, &tlb, &instruction));
    assert(tlb.dirty_page == TLB_PAGE_EMPTY);

    // The first store needs a writable translation. A cold fetch on another
    // page must leave this patch pending until the dispatcher sees it.
    const uint32_t patch = 0xd503201f; // NOP
    assert(tlb_write(&tlb, code, &patch, sizeof(patch)));
    assert(tlb.dirty_page == TLB_PAGE(code));
    pc = 0;
    assert(arm64_read_insn(&pc, &tlb, &instruction));
    assert(tlb.dirty_page == TLB_PAGE(code));
    pc = code;
    assert(arm64_read_insn(&pc, &tlb, &instruction) && instruction == patch);

    tlb.dirty_page = TLB_PAGE_EMPTY;
    const uint32_t replacement = 0xd65f03c0; // RET
    assert(tlb_write(&tlb, code, &replacement, sizeof(replacement)));
    assert(tlb.dirty_page == TLB_PAGE(code));
    c_ic_ivau(&tlb, code);
    assert(invalidated_page == PAGE(code));
    puts("TLB_DIRTY_PAGE_PASS");
}

static void *translate(struct mmu *mmu, addr_t addr, int type) {
    use(mmu, type);
    assert(addr < sizeof(memory));
    return memory + addr;
}

void asbestos_invalidate_page(struct asbestos *asbestos, page_t page) {
    use(asbestos);
    invalidated_page = page;
}

void c_watch_write_hit(addr_t addr, const char *caller) {
    use(addr, caller);
    abort();
}
