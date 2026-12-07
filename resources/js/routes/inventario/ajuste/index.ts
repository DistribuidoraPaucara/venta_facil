import { queryParams, type RouteQueryOptions, type RouteDefinition, type RouteFormDefinition } from './../../../wayfinder'
/**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
export const form = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: form.url(options),
    method: 'get',
})

form.definition = {
    methods: ["get","head"],
    url: '/inventario/ajuste',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
form.url = (options?: RouteQueryOptions) => {
    return form.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
form.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: form.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
form.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: form.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
    const formForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: form.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
        formForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: form.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\InventarioController::form
 * @see app/Http/Controllers/InventarioController.php:1080
 * @route '/inventario/ajuste'
 */
        formForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: form.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    form.form = formForm
/**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
export const crear = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: crear.url(options),
    method: 'get',
})

crear.definition = {
    methods: ["get","head"],
    url: '/inventario/ajuste/nuevo',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
crear.url = (options?: RouteQueryOptions) => {
    return crear.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
crear.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: crear.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
crear.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: crear.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
    const crearForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: crear.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
        crearForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: crear.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\InventarioController::crear
 * @see app/Http/Controllers/InventarioController.php:1176
 * @route '/inventario/ajuste/nuevo'
 */
        crearForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: crear.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    crear.form = crearForm
/**
* @see \App\Http\Controllers\InventarioController::procesar
 * @see app/Http/Controllers/InventarioController.php:1391
 * @route '/inventario/ajuste'
 */
export const procesar = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: procesar.url(options),
    method: 'post',
})

procesar.definition = {
    methods: ["post"],
    url: '/inventario/ajuste',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\InventarioController::procesar
 * @see app/Http/Controllers/InventarioController.php:1391
 * @route '/inventario/ajuste'
 */
procesar.url = (options?: RouteQueryOptions) => {
    return procesar.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\InventarioController::procesar
 * @see app/Http/Controllers/InventarioController.php:1391
 * @route '/inventario/ajuste'
 */
procesar.post = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: procesar.url(options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\InventarioController::procesar
 * @see app/Http/Controllers/InventarioController.php:1391
 * @route '/inventario/ajuste'
 */
    const procesarForm = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: procesar.url(options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\InventarioController::procesar
 * @see app/Http/Controllers/InventarioController.php:1391
 * @route '/inventario/ajuste'
 */
        procesarForm.post = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: procesar.url(options),
            method: 'post',
        })
    
    procesar.form = procesarForm
/**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
export const imprimir = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: imprimir.url(options),
    method: 'get',
})

imprimir.definition = {
    methods: ["get","head"],
    url: '/inventario/ajuste/imprimir',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
imprimir.url = (options?: RouteQueryOptions) => {
    return imprimir.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
imprimir.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: imprimir.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
imprimir.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: imprimir.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
    const imprimirForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: imprimir.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
        imprimirForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: imprimir.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\InventarioController::imprimir
 * @see app/Http/Controllers/InventarioController.php:4063
 * @route '/inventario/ajuste/imprimir'
 */
        imprimirForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: imprimir.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    imprimir.form = imprimirForm
const ajuste = {
    form,
crear,
procesar,
imprimir,
}

export default ajuste