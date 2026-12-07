import { describe, expect, it } from 'vitest'
import {
  FALLBACK_CATEGORY_NAME,
  isSecondLevel,
  normalizeCategoryTree,
  planGalleryCategoryMigration,
  resolveCategoryLevel
} from '../server/lib/category-rules.js'

const root = { id: 'root', name: '场景', parentId: null, level: 1 }
const second = { id: 'second', name: '厕所', parentId: 'root', level: 2 }
const third = { id: 'third', name: '隔间', parentId: 'second', level: 3 }

describe('resolveCategoryLevel', () => {
  it('无父级时是一级分类', () => {
    expect(resolveCategoryLevel(null, [root])).toBe(1)
  })

  it('挂在一级下是二级分类', () => {
    expect(resolveCategoryLevel('root', [root, second])).toBe(2)
  })

  it('不允许在二级下继续建分类', () => {
    expect(() => resolveCategoryLevel('second', [root, second])).toThrow('最多支持两级分类')
  })

  it('父级不存在时报错', () => {
    expect(() => resolveCategoryLevel('missing', [root])).toThrow('父分类不存在')
  })
})

describe('isSecondLevel', () => {
  it('一级分类不算二级', () => {
    expect(isSecondLevel(root)).toBe(false)
  })

  it('有父级的分类算二级', () => {
    expect(isSecondLevel(second)).toBe(true)
  })

  it('空值不算二级', () => {
    expect(isSecondLevel(null)).toBe(false)
  })
})

describe('normalizeCategoryTree', () => {
  it('三级分类上溯挂到一级下，层级压成二级', () => {
    const result = normalizeCategoryTree([root, second, third])
    const migrated = result.find(item => item.id === 'third')

    expect(migrated).toMatchObject({ parentId: 'root', level: 2 })
  })

  it('四级及更深的分类同样折叠到二级', () => {
    const fourth = { id: 'fourth', name: '角落', parentId: 'third', level: 4 }
    const result = normalizeCategoryTree([root, second, third, fourth])
    const migrated = result.find(item => item.id === 'fourth')

    expect(migrated).toMatchObject({ parentId: 'root', level: 2 })
  })

  it('合规的两级结构保持不变', () => {
    const result = normalizeCategoryTree([root, second])

    expect(result).toEqual([root, second])
  })

  it('父级已不存在的孤儿分类提升为一级', () => {
    const orphan = { id: 'orphan', name: '流浪', parentId: 'gone', level: 2 }
    const result = normalizeCategoryTree([orphan])

    expect(result[0]).toMatchObject({ parentId: null, level: 1 })
  })

  it('父级链成环时不会死循环', () => {
    const a = { id: 'a', name: 'A', parentId: 'b', level: 2 }
    const b = { id: 'b', name: 'B', parentId: 'a', level: 2 }
    const result = normalizeCategoryTree([a, b])

    expect(result).toHaveLength(2)
  })
})

describe('planGalleryCategoryMigration', () => {
  const createId = () => 'fallback-new'

  it('把直接绑一级分类的片单迁入「未分类」二级分类', () => {
    const plan = planGalleryCategoryMigration([root, second], [{ id: 'g1', categoryId: 'root' }], createId)

    expect(plan.newCategories).toEqual([
      { id: 'fallback-new', name: FALLBACK_CATEGORY_NAME, parentId: 'root', level: 2 }
    ])
    expect(plan.galleryUpdates).toEqual([{ galleryId: 'g1', categoryId: 'fallback-new' }])
  })

  it('同一一级分类下的多个片单复用同一个新建分类', () => {
    const plan = planGalleryCategoryMigration(
      [root],
      [
        { id: 'g1', categoryId: 'root' },
        { id: 'g2', categoryId: 'root' }
      ],
      createId
    )

    expect(plan.newCategories).toHaveLength(1)
    expect(plan.galleryUpdates.map(item => item.categoryId)).toEqual(['fallback-new', 'fallback-new'])
  })

  it('一级下已有「未分类」时直接复用', () => {
    const existing = { id: 'existing', name: FALLBACK_CATEGORY_NAME, parentId: 'root', level: 2 }
    const plan = planGalleryCategoryMigration([root, existing], [{ id: 'g1', categoryId: 'root' }], createId)

    expect(plan.newCategories).toHaveLength(0)
    expect(plan.galleryUpdates).toEqual([{ galleryId: 'g1', categoryId: 'existing' }])
  })

  it('已经绑在二级分类上的片单不动', () => {
    const plan = planGalleryCategoryMigration([root, second], [{ id: 'g1', categoryId: 'second' }], createId)

    expect(plan.newCategories).toHaveLength(0)
    expect(plan.galleryUpdates).toHaveLength(0)
  })

  it('未分类片单不参与迁移', () => {
    const plan = planGalleryCategoryMigration([root, second], [{ id: 'g1', categoryId: null }], createId)

    expect(plan.newCategories).toHaveLength(0)
    expect(plan.galleryUpdates).toHaveLength(0)
  })
})
