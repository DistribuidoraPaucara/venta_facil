import { queryParams, type RouteQueryOptions, type RouteDefinition, type RouteFormDefinition, applyUrlDefaults } from './../../../../../wayfinder'
/**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/app/ingresos'
 */
const store910772838bb8cfde11ded189bcc43b89 = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: store910772838bb8cfde11ded189bcc43b89.url(options),
    method: 'post',
})

store910772838bb8cfde11ded189bcc43b89.definition = {
    methods: ["post"],
    url: '/api/app/ingresos',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/app/ingresos'
 */
store910772838bb8cfde11ded189bcc43b89.url = (options?: RouteQueryOptions) => {
    return store910772838bb8cfde11ded189bcc43b89.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/app/ingresos'
 */
store910772838bb8cfde11ded189bcc43b89.post = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: store910772838bb8cfde11ded189bcc43b89.url(options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/app/ingresos'
 */
    const store910772838bb8cfde11ded189bcc43b89Form = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: store910772838bb8cfde11ded189bcc43b89.url(options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/app/ingresos'
 */
        store910772838bb8cfde11ded189bcc43b89Form.post = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: store910772838bb8cfde11ded189bcc43b89.url(options),
            method: 'post',
        })
    
    store910772838bb8cfde11ded189bcc43b89.form = store910772838bb8cfde11ded189bcc43b89Form
    /**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/ingresos'
 */
const store29fb8844c925563202cb896901d83eda = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: store29fb8844c925563202cb896901d83eda.url(options),
    method: 'post',
})

store29fb8844c925563202cb896901d83eda.definition = {
    methods: ["post"],
    url: '/api/ingresos',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/ingresos'
 */
store29fb8844c925563202cb896901d83eda.url = (options?: RouteQueryOptions) => {
    return store29fb8844c925563202cb896901d83eda.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/ingresos'
 */
store29fb8844c925563202cb896901d83eda.post = (options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: store29fb8844c925563202cb896901d83eda.url(options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/ingresos'
 */
    const store29fb8844c925563202cb896901d83edaForm = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: store29fb8844c925563202cb896901d83eda.url(options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::store
 * @see app/Http/Controllers/Api/IngresosController.php:136
 * @route '/api/ingresos'
 */
        store29fb8844c925563202cb896901d83edaForm.post = (options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: store29fb8844c925563202cb896901d83eda.url(options),
            method: 'post',
        })
    
    store29fb8844c925563202cb896901d83eda.form = store29fb8844c925563202cb896901d83edaForm

export const store = {
    '/api/app/ingresos': store910772838bb8cfde11ded189bcc43b89,
    '/api/ingresos': store29fb8844c925563202cb896901d83eda,
}

/**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
export const indexApp = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: indexApp.url(options),
    method: 'get',
})

indexApp.definition = {
    methods: ["get","head"],
    url: '/api/app/ingresos',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
indexApp.url = (options?: RouteQueryOptions) => {
    return indexApp.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
indexApp.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: indexApp.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
indexApp.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: indexApp.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
    const indexAppForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: indexApp.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
        indexAppForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: indexApp.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\IngresosController::indexApp
 * @see app/Http/Controllers/Api/IngresosController.php:48
 * @route '/api/app/ingresos'
 */
        indexAppForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: indexApp.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    indexApp.form = indexAppForm
/**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
export const showApp = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: showApp.url(args, options),
    method: 'get',
})

showApp.definition = {
    methods: ["get","head"],
    url: '/api/app/ingresos/{ingreso}',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
showApp.url = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { ingreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { ingreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    ingreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        ingreso: typeof args.ingreso === 'object'
                ? args.ingreso.id
                : args.ingreso,
                }

    return showApp.definition.url
            .replace('{ingreso}', parsedArgs.ingreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
showApp.get = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: showApp.url(args, options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
showApp.head = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: showApp.url(args, options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
    const showAppForm = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: showApp.url(args, options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
        showAppForm.get = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: showApp.url(args, options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\IngresosController::showApp
 * @see app/Http/Controllers/Api/IngresosController.php:90
 * @route '/api/app/ingresos/{ingreso}'
 */
        showAppForm.head = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: showApp.url(args, {
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    showApp.form = showAppForm
/**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/app/ingresos/{ingreso}/anular'
 */
const anular4223a20317d82a950e85ef40472c088b = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anular4223a20317d82a950e85ef40472c088b.url(args, options),
    method: 'post',
})

anular4223a20317d82a950e85ef40472c088b.definition = {
    methods: ["post"],
    url: '/api/app/ingresos/{ingreso}/anular',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/app/ingresos/{ingreso}/anular'
 */
anular4223a20317d82a950e85ef40472c088b.url = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { ingreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { ingreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    ingreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        ingreso: typeof args.ingreso === 'object'
                ? args.ingreso.id
                : args.ingreso,
                }

    return anular4223a20317d82a950e85ef40472c088b.definition.url
            .replace('{ingreso}', parsedArgs.ingreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/app/ingresos/{ingreso}/anular'
 */
anular4223a20317d82a950e85ef40472c088b.post = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anular4223a20317d82a950e85ef40472c088b.url(args, options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/app/ingresos/{ingreso}/anular'
 */
    const anular4223a20317d82a950e85ef40472c088bForm = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: anular4223a20317d82a950e85ef40472c088b.url(args, options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/app/ingresos/{ingreso}/anular'
 */
        anular4223a20317d82a950e85ef40472c088bForm.post = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: anular4223a20317d82a950e85ef40472c088b.url(args, options),
            method: 'post',
        })
    
    anular4223a20317d82a950e85ef40472c088b.form = anular4223a20317d82a950e85ef40472c088bForm
    /**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/ingresos/{ingreso}/anular'
 */
const anularb70d44be8ba38a21693859b0e2fd989a = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anularb70d44be8ba38a21693859b0e2fd989a.url(args, options),
    method: 'post',
})

anularb70d44be8ba38a21693859b0e2fd989a.definition = {
    methods: ["post"],
    url: '/api/ingresos/{ingreso}/anular',
} satisfies RouteDefinition<["post"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/ingresos/{ingreso}/anular'
 */
anularb70d44be8ba38a21693859b0e2fd989a.url = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { ingreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { ingreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    ingreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        ingreso: typeof args.ingreso === 'object'
                ? args.ingreso.id
                : args.ingreso,
                }

    return anularb70d44be8ba38a21693859b0e2fd989a.definition.url
            .replace('{ingreso}', parsedArgs.ingreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/ingresos/{ingreso}/anular'
 */
anularb70d44be8ba38a21693859b0e2fd989a.post = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'post'> => ({
    url: anularb70d44be8ba38a21693859b0e2fd989a.url(args, options),
    method: 'post',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/ingresos/{ingreso}/anular'
 */
    const anularb70d44be8ba38a21693859b0e2fd989aForm = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
        action: anularb70d44be8ba38a21693859b0e2fd989a.url(args, options),
        method: 'post',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::anular
 * @see app/Http/Controllers/Api/IngresosController.php:282
 * @route '/api/ingresos/{ingreso}/anular'
 */
        anularb70d44be8ba38a21693859b0e2fd989aForm.post = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'post'> => ({
            action: anularb70d44be8ba38a21693859b0e2fd989a.url(args, options),
            method: 'post',
        })
    
    anularb70d44be8ba38a21693859b0e2fd989a.form = anularb70d44be8ba38a21693859b0e2fd989aForm

export const anular = {
    '/api/app/ingresos/{ingreso}/anular': anular4223a20317d82a950e85ef40472c088b,
    '/api/ingresos/{ingreso}/anular': anularb70d44be8ba38a21693859b0e2fd989a,
}

/**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
export const index = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})

index.definition = {
    methods: ["get","head"],
    url: '/api/ingresos',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
index.url = (options?: RouteQueryOptions) => {
    return index.definition.url + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
index.get = (options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: index.url(options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
index.head = (options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: index.url(options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
    const indexForm = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: index.url(options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
        indexForm.get = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url(options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\IngresosController::index
 * @see app/Http/Controllers/Api/IngresosController.php:30
 * @route '/api/ingresos'
 */
        indexForm.head = (options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: index.url({
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    index.form = indexForm
/**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
export const show = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: show.url(args, options),
    method: 'get',
})

show.definition = {
    methods: ["get","head"],
    url: '/api/ingresos/{ingreso}',
} satisfies RouteDefinition<["get","head"]>

/**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
show.url = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions) => {
    if (typeof args === 'string' || typeof args === 'number') {
        args = { ingreso: args }
    }

            if (typeof args === 'object' && !Array.isArray(args) && 'id' in args) {
            args = { ingreso: args.id }
        }
    
    if (Array.isArray(args)) {
        args = {
                    ingreso: args[0],
                }
    }

    args = applyUrlDefaults(args)

    const parsedArgs = {
                        ingreso: typeof args.ingreso === 'object'
                ? args.ingreso.id
                : args.ingreso,
                }

    return show.definition.url
            .replace('{ingreso}', parsedArgs.ingreso.toString())
            .replace(/\/+$/, '') + queryParams(options)
}

/**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
show.get = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'get'> => ({
    url: show.url(args, options),
    method: 'get',
})
/**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
show.head = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteDefinition<'head'> => ({
    url: show.url(args, options),
    method: 'head',
})

    /**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
    const showForm = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
        action: show.url(args, options),
        method: 'get',
    })

            /**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
        showForm.get = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: show.url(args, options),
            method: 'get',
        })
            /**
* @see \App\Http\Controllers\Api\IngresosController::show
 * @see app/Http/Controllers/Api/IngresosController.php:269
 * @route '/api/ingresos/{ingreso}'
 */
        showForm.head = (args: { ingreso: number | { id: number } } | [ingreso: number | { id: number } ] | number | { id: number }, options?: RouteQueryOptions): RouteFormDefinition<'get'> => ({
            action: show.url(args, {
                        [options?.mergeQuery ? 'mergeQuery' : 'query']: {
                            _method: 'HEAD',
                            ...(options?.query ?? options?.mergeQuery ?? {}),
                        }
                    }),
            method: 'get',
        })
    
    show.form = showForm
const IngresosController = { store, indexApp, showApp, anular, index, show }

export default IngresosController